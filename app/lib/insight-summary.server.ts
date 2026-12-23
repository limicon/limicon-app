/**
 * What the Summary page counts (docs/feature-analytics.md → Summary): a few figures for the edition
 * so far, the last 7 days beside the 7 before, and each figure week by week.
 */
import type { Db } from "~/lib/db.server";
import { ticketHolders } from "~/lib/insight-features.server";
import type { Recording } from "~/lib/insight-funnels.server";
import { TEAM_ZONE, weeksUpTo, type WeekCount } from "~/lib/insights";
import { instantToZoned } from "~/lib/zoned-time";

const DAY = 86_400_000;

/** Weeks each chart goes back. */
const WEEKS = 12;

export const MEASURES = ["active", "tickets", "sessions", "rsvps", "harvests"] as const;
export type Measure = (typeof MEASURES)[number];

export type SummaryMeasure = {
  /** Null while nothing says, as before recording began. */
  lastWeek: number | null;
  weekBefore: number | null;
  weekly: WeekCount[];
};
export type Summary = {
  measures: Record<Measure, SummaryMeasure>;
  /** Ticket holders now, and those of them whose visits are counted. */
  members: number;
  counted: number;
  /** Published sessions and RSVPs as they stand, each date of a repeating session on its own. */
  sessions: number;
  rsvps: number;
  /** Harvest forms owed for sessions that have ended, and how many of those were sent. */
  harvestsOwed: number;
  harvestsSent: number;
  /** The charts end with the week we're in, rather than the edition's last. */
  current: boolean;
};

const opensMembers = (sql: Db) => sql`e.name = 'page_viewed' and (e.route = '/members' or e.route like '/members/%')`;
const weekOf = (sql: Db, at: ReturnType<Db>) => sql`date_trunc('week', ${at} at time zone 'America/Toronto')::date`;

type WeekRow = { measure: Measure; week: string; count: number; last: number; before: number };

export async function getSummary(sql: Db, editionId: number, { team }: { team: boolean }, recording: Recording, now = new Date()): Promise<Summary> {
  const members = ticketHolders(sql, editionId, team);
  const recent = (at: ReturnType<Db>) => sql`${at} > ${now}::timestamptz - interval '7 days' and ${at} <= ${now}`;
  const earlier = (at: ReturnType<Db>) => sql`${at} > ${now}::timestamptz - interval '14 days' and ${at} <= ${now}::timestamptz - interval '7 days'`;
  const [[totals], made, active] = await Promise.all([
    sql<(Pick<Summary, "members" | "counted" | "sessions" | "rsvps" | "harvestsOwed" | "harvestsSent"> & { endsOn: string | null })[]>`
      with members as (${members}),
      held as (
        select r.*, s.published and s.ends_at <= ${now} as ended, exists (select 1 from public.session_harvests v where v.session_id = r.session_id and v.profile_id = r.profile_id) as sent
        from public.session_rsvps r join public.sessions s on s.id = r.session_id
        where s.edition_id = ${editionId} and r.profile_id in (select id from members)
      )
      select (select count(*) from members)::int as members, (select count(*) from members where count_visits)::int as counted,
             (select count(*) from public.sessions s where ${countedSessions(sql, editionId, team)})::int as sessions,
             (select count(*) from held)::int as rsvps,
             (select count(*) from held where ended and status = 'registered')::int as "harvestsOwed",
             (select count(*) from held where ended and status = 'registered' and sent)::int as "harvestsSent",
             (select ends_on::text from public.editions where id = ${editionId}) as "endsOn"
    `,
    sql<WeekRow[]>`
      with members as (${members}),
      made as (
        select 'tickets' as measure, min(t.created_at) as at from public.tickets t
        where t.edition_id = ${editionId} and t.status in ('paid', 'comp') and t.profile_id in (select id from members) group by t.profile_id
        union all
        select 'sessions', coalesce(
                 (select min(l.at) from public.change_log l where l.table_name = 'sessions' and l.row_id = s.id::text and l.new_row->>'published' = 'true'),
                 s.created_at)
        from public.sessions s where ${countedSessions(sql, editionId, team)}
        union all
        select 'rsvps', r.created_at from public.session_rsvps r join public.sessions s on s.id = r.session_id
        where s.edition_id = ${editionId} and r.profile_id in (select id from members)
        union all
        select 'harvests', v.submitted_at from public.session_harvests v join public.sessions s on s.id = v.session_id
        where s.edition_id = ${editionId} and v.profile_id in (select id from members)
      )
      select measure, ${weekOf(sql, sql`at`)}::text as week, count(*)::int as count,
             count(*) filter (where ${recent(sql`at`)})::int as last, count(*) filter (where ${earlier(sql`at`)})::int as before
      from made group by 1, 2
    `,
    recording.over
      ? sql<WeekRow[]>`
          select 'active' as measure, starts_on::text as week, sum(people)::int as count, 0 as last, 0 as before from public.analytics_totals
          where edition_id = ${editionId} and period = 'week' and name = 'active_members' and (${team} or not team) group by starts_on
        `
      : sql<WeekRow[]>`
          -- One row a person and week first, which is far quicker than counting distinct people in every event.
          with weeks as materialized (
            select e.profile_id, ${weekOf(sql, sql`e.at`)} as week, bool_or(${recent(sql`e.at`)}) as last, bool_or(${earlier(sql`e.at`)}) as before
            from public.analytics_events e
            where e.edition_id = ${editionId} and ${opensMembers(sql)} and e.profile_id is not null group by 1, 2
          ), came as (
            select w.* from weeks w join (${members}) m on m.id = w.profile_id where m.count_visits
          )
          select 'active' as measure, week::text as week, count(*)::int as count, 0 as last, 0 as before from came group by 2
          union all
          -- Seven days touch two weeks, so people are counted across them rather than added up.
          select 'active', '', 0, count(distinct profile_id) filter (where last)::int, count(distinct profile_id) filter (where before)::int from came
        `,
  ]);

  const day = (at: Date) => instantToZoned(at, TEAM_ZONE).date;
  const weeks = weeksUpTo(recording.over ? totals!.endsOn! : day(now), WEEKS);
  const rows = [...made, ...active];
  const daysRecorded = recording.since ? (now.getTime() - recording.since.getTime()) / DAY : 0;
  const measure = (key: Measure): SummaryMeasure => {
    const own = rows.filter((row) => row.measure === key);
    const sum = (part: "last" | "before") => own.reduce((total, row) => total + row[part], 0);
    const recorded = key === "active" ? recording : null;
    // A week before recording began has no figure, rather than nobody in it.
    const firstWeek = !recorded ? null : recorded.over ? own.map((row) => row.week).sort()[0] ?? "9999" : recorded.since ? weeksUpTo(day(recorded.since), 1)[0]! : "9999";
    return {
      lastWeek: recorded && (recorded.over || !recorded.since) ? null : sum("last"),
      weekBefore: recorded && (recorded.over || daysRecorded < 14) ? null : sum("before"),
      weekly: weeks.map((week) => ({ weekOf: week, count: firstWeek !== null && week < firstWeek ? null : own.find((row) => row.week === week)?.count ?? 0 })),
    };
  };
  const { endsOn: _, ...figures } = totals!;
  return { ...figures, measures: Object.fromEntries(MEASURES.map((key) => [key, measure(key)])) as Summary["measures"], current: !recording.over };
}

/** Sessions on the calendar, without the team's own unless asked. `s` is the session row. */
const countedSessions = (sql: Db, editionId: number, team: boolean) => sql`
  s.edition_id = ${editionId} and s.published
  and (${team} or s.created_by is null or not exists (select 1 from public.admin_permissions a where a.profile_id = s.created_by))
`;

/**
 * Keeps how many ticket holders came in each week from `week` on, up to yesterday, since that can't
 * be worked out once events are deleted. The daily job has already taken those weeks' totals away.
 */
export async function storeActiveWeeks(sql: Db, editionId: number, { week, today }: { week: string; today: string }) {
  await sql`
    insert into public.analytics_totals (edition_id, period, starts_on, name, team, events, people)
    select ${editionId}, 'week', c.week, 'active_members', c.team, count(*), count(distinct c.profile_id)
    from (
      select ${weekOf(sql, sql`e.at`)} as week, (e.at at time zone 'America/Toronto')::date as day, e.profile_id,
             exists (select 1 from public.admin_permissions a where a.profile_id = e.profile_id) as team
      from public.analytics_events e
      where e.edition_id = ${editionId} and ${opensMembers(sql)}
        and exists (select 1 from public.tickets t where t.profile_id = e.profile_id and t.edition_id = ${editionId} and t.status in ('paid', 'comp'))
    ) c
    where c.week >= ${week}::date and c.day < ${today}::date
    group by c.week, c.team
  `;
}
