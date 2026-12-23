/** Where registrations come from, and which tickets they choose (docs/feature-analytics.md → From visitor to account). What anyone wrote stays here: callers get counts. */
import type { Db } from "~/lib/db.server";
import { ticketHolders } from "~/lib/insight-features.server";
import type { Recording } from "~/lib/insight-funnels.server";
import { keepCounts, readKept, type Counts } from "~/lib/insight-kept.server";
import { sortHeard, type HeardCounts, type InsightFilters } from "~/lib/insights";
import { ARRIVALS, type Arrival } from "~/lib/page-view";

type Dates = Pick<InsightFilters, "from" | "to" | "team">;
const KEPT = "arrivals";
/** The registration form's own question, which admins can reword or take away but which keeps this key. */
const HEARD = "heard_about";

/** Everywhere outside Limicon a visitor can come from. */
export const SOURCES = ARRIVALS.filter((from) => from !== "limicon");
export type Source = Exclude<Arrival, "limicon">;

export type Sources = {
  /** Arrivals at the public pages by signed-out visitors, as times rather than people. Null while nothing says. */
  arrivals: Record<Source, number> | null;
  /** Ticket holders who bought or were given a ticket on the dates chosen. */
  holders: number;
  comped: number;
  heard: HeardCounts;
  /** Bought tickets, by tier, those nobody chose included. */
  tiers: { name: string; priceCents: number | null; people: number }[];
};

const countArrivals = (sql: Db, editionId: number, { from, to }: Pick<Dates, "from" | "to">) => sql<{ source: Source; count: number }[]>`
  select e.props->>'from' as source, count(*)::int as count from public.analytics_events e
  where e.edition_id = ${editionId} and e.name = 'page_viewed' and not e.signed_in and e.props->>'from' = any (${SOURCES}::text[])
    and (${from}::timestamptz is null or e.at >= ${from}) and (${to}::timestamptz is null or e.at < ${to})
  group by 1
`;
const bySource = (counts: Counts) => Object.fromEntries(SOURCES.map((from) => [from, counts[from] ?? 0])) as Record<Source, number>;

export async function getSources(sql: Db, editionId: number, filters: Dates, recording: Recording): Promise<Sources> {
  const { from, to, team } = filters;
  const held = sql`
    select t.profile_id, t.tier_id, t.status from public.tickets t join (${ticketHolders(sql, editionId, team)}) p on p.id = t.profile_id
    where t.edition_id = ${editionId} and t.status in ('paid', 'comp') and (${from}::timestamptz is null or t.created_at >= ${from}) and (${to}::timestamptz is null or t.created_at < ${to})
  `;
  const arrived = async () => {
    if (recording.over) {
      const kept = from || to ? null : await readKept(sql, editionId, KEPT, true);
      return kept && bySource(kept);
    }
    if (!recording.since) return null;
    return bySource(Object.fromEntries((await countArrivals(sql, editionId, filters)).map((row) => [row.source, row.count])));
  };
  const [arrivals, [people], answers, tiers] = await Promise.all([
    arrived(),
    sql<{ holders: number; comped: number }[]>`select count(*)::int as holders, count(*) filter (where status = 'comp')::int as comped from (${held}) h`,
    sql<{ answer: string }[]>`
      select a.answer from public.registration_answers a join (${held}) h on h.profile_id = a.profile_id
      where a.edition_id = ${editionId} and a.question = ${HEARD} and btrim(a.answer) <> ''
    `,
    sql<Sources["tiers"]>`
      select coalesce(t.name, 'No tier') as name, t.price_cents as "priceCents", count(h.profile_id)::int as people
      from (select * from public.ticket_tiers where edition_id = ${editionId}) t
      full join (select * from (${held}) x where status = 'paid') h on h.tier_id = t.id
      group by t.id, t.name, t.price_cents, t.sort_order order by t.sort_order nulls last, t.name
    `,
  ]);
  return { arrivals, ...people!, heard: sortHeard(answers.map((row) => row.answer)), tiers: [...tiers] };
}

/** Signed-out visitors are nobody's, so none are the team's. */
export async function storeArrivals(sql: Db, edition: { id: number; year: number }) {
  const counts = bySource(Object.fromEntries((await countArrivals(sql, edition.id, { from: null, to: null })).map((row) => [row.source, row.count])));
  await keepCounts(sql, edition, KEPT, counts, counts);
}
