/**
 * Sessions offered against sessions wanted, for the Sessions page (docs/feature-analytics.md →
 * Attending): RSVPs and who came, by type, weekday and time of day. Sessions have no limit on
 * places, so what's wanted shows in RSVPs per session.
 * It reads the app's own tables, so it needs nothing recorded and never runs out.
 */
import type { Db } from "~/lib/db.server";
import { activePeople, ticketHolders } from "~/lib/insight-features.server";
import { sumDemand, TEAM_ZONE, type DemandSession, type DemandTables, type InsightFilters } from "~/lib/insights";

type Dates = Pick<InsightFilters, "from" | "to" | "team">;

export type Demand = DemandTables & {
  /** Ticket holders, and those of them with a place in at least one of the sessions. */
  members: number;
  going: number;
  /** RSVPs members took back before the session began and didn't make again, and those in its last day. */
  cancelled: number;
  cancelledLate: number;
  /** People hosts ticked off as having come without an RSVP. */
  dropIns: number;
  /** Sessions in the next 7 days that nobody has RSVPed to, whichever dates are chosen, by name so the team can help. */
  quiet: { id: string; title: string; startsAt: Date }[];
};

const places = (sql: Db, team: boolean) => sql`
  select r.session_id, r.profile_id from public.session_rsvps r join (${activePeople(sql, team)}) p on p.id = r.profile_id where r.status = 'registered'
`;

export async function getQuietSessions(sql: Db, editionId: number, team: boolean, now = new Date()): Promise<Demand["quiet"]> {
  return [...await sql<Demand["quiet"]>`
    select s.id, s.title, s.starts_at as "startsAt" from public.sessions s
    where s.edition_id = ${editionId} and s.published and s.starts_at > ${now} and s.starts_at <= ${now}::timestamptz + interval '7 days'
      and not exists (select 1 from (${places(sql, team)}) r where r.session_id = s.id)
    order by s.starts_at, s.title
  `];
}

/** Published sessions that begin on the filters' dates. Each date of a repeating session is one. */
export async function getDemand(sql: Db, editionId: number, { from, to, team }: Dates, now = new Date()): Promise<Demand> {
  const chosen = sql`
    s.edition_id = ${editionId} and s.published and (${from}::timestamptz is null or s.starts_at >= ${from}) and (${to}::timestamptz is null or s.starts_at < ${to})
  `;
  const [sessions, [totals], quiet] = await Promise.all([
    sql<DemandSession[]>`
      with rsvps as materialized (${places(sql, team)})
      select s.session_types as types, extract(isodow from s.starts_at at time zone ${TEAM_ZONE})::int as weekday, extract(hour from s.starts_at at time zone ${TEAM_ZONE})::int as hour,
             -- Following the Join link is what shows who came, which people meeting in person don't do.
             s.ends_at <= ${now} and s.meeting_link is not null and not 'in_person' = any (s.session_types) as "showsWhoCame",
             count(r.profile_id)::int as rsvps, count(a.profile_id)::int as came
      from public.sessions s
      left join rsvps r on r.session_id = s.id
      left join public.session_attendance a on a.session_id = s.id and a.profile_id = r.profile_id
      where ${chosen}
      group by s.id
    `,
    sql<Pick<Demand, "members" | "going" | "cancelled" | "cancelledLate" | "dropIns">[]>`
      with members as materialized (select m.id from (${ticketHolders(sql, editionId, team)}) m),
      people as materialized (select p.id from (${activePeople(sql, team)}) p),
      took_back as (
        select c.old_row->>'session_id' as session_id, c.old_row->>'profile_id' as profile_id, max(c.at) as at
        from public.change_log c
        -- Only the member's own cancelling: taking a session off the calendar removes its RSVPs too.
        where c.table_name = 'session_rsvps' and c.action = 'delete' and c.old_row->>'status' = 'registered' and c.actor_id::text = c.old_row->>'profile_id'
        group by 1, 2
      ),
      cancelled as (
        select t.at, s.starts_at from took_back t join public.sessions s on s.id = t.session_id::uuid join people p on p.id = t.profile_id::uuid
        where ${chosen} and t.at < s.starts_at
          -- "not in", so every RSVP is read once rather than each person's for each one they took back.
          and (t.session_id, t.profile_id) not in (select r.session_id::text, r.profile_id::text from public.session_rsvps r)
      )
      select (select count(*) from members)::int as members,
             (select count(*) from members m where exists (
               select 1 from public.session_rsvps r join public.sessions s on s.id = r.session_id where r.profile_id = m.id and r.status = 'registered' and ${chosen}
             ))::int as going,
             (select count(*) from cancelled)::int as cancelled,
             (select count(*) from cancelled where at > starts_at - interval '24 hours')::int as "cancelledLate",
             (select count(*) from public.session_attendance a join public.sessions s on s.id = a.session_id join people p on p.id = a.profile_id
               where ${chosen} and not exists (select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = a.profile_id))::int as "dropIns"
    `,
    getQuietSessions(sql, editionId, team, now),
  ]);
  return { ...sumDemand(sessions), ...totals!, quiet };
}
