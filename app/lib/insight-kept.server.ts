/** Counts kept for good beside the daily totals, for what can't be worked out once events are deleted (docs/feature-analytics.md → Totals and deletion). */
import type { Db } from "~/lib/db.server";

export type Counts = Record<string, number>;

/** An edition's counts kept under `name`, by dimension, or null when none were. */
export async function readKept(sql: Db, editionId: number, name: string, team: boolean): Promise<Counts | null> {
  const rows = await sql<{ dimension: string; people: number }[]>`
    select dimension, sum(people)::int as people from public.analytics_totals
    where edition_id = ${editionId} and period = 'edition' and name = ${name} and (${team} or not team) group by 1
  `;
  return rows.length ? Object.fromEntries(rows.map((row) => [row.dimension, row.people])) : null;
}

/** Keeps an edition's counts, replacing the last ones. `everyone` includes the team, which is kept apart. */
export async function keepCounts(sql: Db, edition: { id: number; year: number }, name: string, members: Counts, everyone: Counts) {
  const rows = Object.entries(everyone).flatMap(([dimension, count]) => [
    { dimension, team: false, people: members[dimension] ?? 0 }, { dimension, team: true, people: count - (members[dimension] ?? 0) },
  ]);
  await sql`delete from public.analytics_totals where edition_id = ${edition.id} and period = 'edition' and name = ${name}`;
  await sql`
    insert into public.analytics_totals (edition_id, period, starts_on, name, dimension, team, events, people)
    select ${edition.id}, 'edition', make_date(${edition.year}::int, 1, 1), ${name}, t.dimension, t.team, t.people, t.people
    from jsonb_to_recordset(${sql.json(rows)}) as t (dimension text, team boolean, people integer)
  `;
}
