/** Whether ticket holders come into the Members area, how soon, and whether they come back (docs/feature-analytics.md → Coming back). Callers get counts, never whose. */
import type { Db } from "~/lib/db.server";
import { isTeam, type Recording } from "~/lib/insight-funnels.server";
import { keepCounts, readKept } from "~/lib/insight-kept.server";
import { opensMembers, weekOf } from "~/lib/insight-summary.server";
import { returningCounts, readReturning, type InsightFilters, type Returning, type Visitor } from "~/lib/insights";

type Dates = Pick<InsightFilters, "from" | "to" | "team">;
const KEPT = "returning";

/** People who got their ticket on the filters' dates. Null when their visits are gone and weren't kept for those dates. */
export async function getReturning(sql: Db, editionId: number, filters: Dates, recording: Recording, now = new Date()): Promise<Returning | null> {
  if (recording.over) {
    const kept = filters.from || filters.to ? null : await readKept(sql, editionId, KEPT, filters.team);
    return kept && readReturning(kept);
  }
  if (!recording.since) return null;
  const [people, endsOn] = await Promise.all([visitors(sql, editionId, filters), lastDay(sql, editionId)]);
  return readReturning(returningCounts(people.filter((p) => filters.team || !p.team), recording.since, now, endsOn));
}

async function lastDay(sql: Db, editionId: number) {
  const [row] = await sql<{ endsOn: string | null }[]>`select ends_on::text as "endsOn" from public.editions where id = ${editionId}`;
  return row?.endsOn ?? null;
}

async function visitors(sql: Db, editionId: number, { from, to }: Pick<Dates, "from" | "to">) {
  return await sql<(Visitor & { team: boolean })[]>`
    with visits as materialized (
      select e.profile_id, ${weekOf(sql, sql`e.at`)} as week, min(e.at) as first from public.analytics_events e
      where e.edition_id = ${editionId} and ${opensMembers(sql)} and e.profile_id is not null group by 1, 2
    ), held as (
      select profile_id, min(created_at) as at from public.tickets where edition_id = ${editionId} and status in ('paid', 'comp') group by 1
    )
    select h.at as ticket, p.count_visits as counted, ${isTeam(sql)} as team, min(v.first) as first,
           coalesce(array_agg(v.week::text order by v.week) filter (where v.week is not null), '{}') as weeks
    from held h join public.profiles p on p.id = h.profile_id left join visits v on v.profile_id = p.id
    where p.deactivated_at is null and (${from}::timestamptz is null or h.at >= ${from}) and (${to}::timestamptz is null or h.at < ${to})
    group by p.id, h.at
  `;
}

export async function storeReturning(sql: Db, edition: { id: number; year: number }, { since }: Recording, now: Date) {
  if (!since) return;
  const [people, endsOn] = await Promise.all([visitors(sql, edition.id, { from: null, to: null }), lastDay(sql, edition.id)]);
  const count = (some: Visitor[]) => returningCounts(some, since, now, endsOn);
  await keepCounts(sql, edition, KEPT, count(people.filter((p) => !p.team)), count(people));
}
