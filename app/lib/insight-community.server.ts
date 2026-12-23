/**
 * What the Community page counts (docs/feature-analytics.md → Community, Updates and notifications):
 * who reads and who takes part, whether posts are answered, and whether Updates and notifications
 * reach people. Private chats are never counted here. Nobody is named, and callers get counts.
 */
import type { Db } from "~/lib/db.server";
import { ticketHolders } from "~/lib/insight-features.server";
import type { Recording } from "~/lib/insight-funnels.server";
import { CHART_WEEKS, fillWeeks, firstRecordedWeek, lastChartDay, RATE_MIN, weeksUpTo, type InsightFilters, type WeekCount } from "~/lib/insights";

export const ACTS = ["read", "reacted", "commented", "posted"] as const;
export type Act = (typeof ACTS)[number];

type Dates = Pick<InsightFilters, "from" | "to" | "team">;

export type TakingPart = {
  members: number;
  /** Those of them whose visits are counted, the most who can show as readers. */
  counted: number;
  /** People who did each at least once. `read` is null while nothing records it. */
  people: Record<Act, number | null>;
  /** Readers who did none of the rest, or null likewise. */
  readOnly: number | null;
  weekly: Record<Act, WeekCount[]>;
};

/** When this edition's part of Community and Updates begins, since their posts don't say which edition they're from. */
const opens = (sql: Db, editionId: number) => sql`
  coalesce((select (max(b.ends_on) + 1)::timestamp at time zone 'America/Toronto' from public.editions b join public.editions e on b.year < e.year where e.id = ${editionId}), '-infinity')
`;
const within = (sql: Db, editionId: number, at: ReturnType<Db>, { from, to }: Dates) => sql`
  ${at} >= ${opens(sql, editionId)} and (${from}::timestamptz is null or ${at} >= ${from}) and (${to}::timestamptz is null or ${at} < ${to})
`;

/** How many ticket holders read, reacted, commented and posted, on the filters' dates and in each of the last 12 weeks. */
export async function getTakingPart(sql: Db, editionId: number, filters: Dates, recording: Recording, now = new Date()): Promise<TakingPart> {
  const members = ticketHolders(sql, editionId, filters.team);
  const live = recording.since !== null && !recording.over;
  const [[totals], rows, kept] = await Promise.all([
    sql<{ members: number; counted: number; endsOn: string | null }[]>`
      select count(*)::int as members, count(*) filter (where count_visits)::int as counted, (select ends_on::text from public.editions where id = ${editionId}) as "endsOn" from (${members}) m
    `,
    sql<{ act: Act | "read_only"; week: string | null; people: number }[]>`
      with members as materialized (select m.id, m.count_visits from (${members}) m),
      acts as materialized (
        select a.act, a.who, a.at from (
          select 'posted' as act, author_id as who, created_at as at from public.community_posts
          union all select 'commented', author_id, created_at from public.community_comments
          union all select 'reacted', profile_id, created_at from public.community_post_likes
          union all select 'reacted', profile_id, created_at from public.community_comment_likes
        ) a join members m on m.id = a.who
        union all
        -- Once a person and Toronto day, which is all the dates and weeks below can tell apart.
        select 'read', e.profile_id, min(e.at) from public.analytics_events e
        where ${live} and e.edition_id = ${editionId} and e.name = 'page_viewed' and e.route = '/members/community'
          and e.profile_id in (select id from members where count_visits)
        group by e.profile_id, (e.at at time zone 'America/Toronto')::date
      ), chosen as (select act, who from acts where ${within(sql, editionId, sql`at`, filters)} group by 1, 2)
      select act, null as week, count(*)::int as people from chosen group by 1
      union all
      select 'read_only', null, count(*)::int from chosen c where c.act = 'read' and not exists (select 1 from chosen o where o.who = c.who and o.act <> 'read')
      union all
      select act, date_trunc('week', at at time zone 'America/Toronto')::date::text, count(distinct who)::int from acts group by 1, 2
    `,
    recording.over
      ? sql<{ act: "read" | "read_only"; week: string | null; people: number }[]>`
          select case when name = 'community_read_only' then 'read_only' else 'read' end as act, case when period = 'week' then starts_on::text end as week, sum(people)::int as people
          from public.analytics_totals
          where edition_id = ${editionId} and (${filters.team} or not team) and dimension = ''
            and ((name = 'page_viewed' and route = '/members/community' and period in ('week', 'edition')) or (name = 'community_read_only' and period = 'edition'))
          group by 1, 2
        `
      : [],
  ]);
  const all = [...(recording.over ? rows.filter((r) => r.act !== "read_only") : rows), ...kept];
  const people = (act: Act | "read_only") => all.find((r) => r.act === act && r.week === null)?.people ?? 0;
  const recorded = live || recording.over;
  const weeks = weeksUpTo(lastChartDay(recording.over, totals!.endsOn, now), CHART_WEEKS);
  const weekly = (act: Act) => {
    const own = all.flatMap((r) => (r.act === act && r.week !== null ? [{ week: r.week, count: r.people }] : []));
    return fillWeeks(weeks, own, act === "read" ? firstRecordedWeek(recording, own) : null);
  };
  return {
    members: totals!.members, counted: totals!.counted,
    people: { read: recorded ? people("read") : null, reacted: people("reacted"), commented: people("commented"), posted: people("posted") },
    readOnly: recorded ? people("read_only") : null,
    weekly: Object.fromEntries(ACTS.map((act) => [act, weekly(act)])) as TakingPart["weekly"],
  };
}

export type Conversation = {
  posts: number; comments: number; replies: number; reactions: number;
  /** Posts at least two days old, and those of them nobody but their author has commented on. */
  settled: number; unanswered: number;
  /** Half the answered posts got their first comment from someone else within this many hours. Null when none has. */
  hoursToAnswer: number | null;
  /** Percent of posts from the five people who posted most, or null when too few people post to say. */
  topFive: number | null;
};

/** Whether posts on the filters' dates start conversations. Anyone's answer counts, the team's included. */
export async function getConversation(sql: Db, editionId: number, filters: Dates, now = new Date()): Promise<Conversation> {
  const [row] = await sql<(Omit<Conversation, "topFive"> & { posters: number; topPosts: number })[]>`
    with members as materialized (select m.id from (${ticketHolders(sql, editionId, filters.team)}) m),
    posts as materialized (
      select p.id, p.author_id, p.created_at,
             (select min(c.created_at) from public.community_comments c where c.post_id = p.id and c.author_id <> p.author_id) as answered
      from public.community_posts p where p.author_id in (select id from members) and ${within(sql, editionId, sql`p.created_at`, filters)}
    ), comments as (
      select c.parent_id from public.community_comments c where c.author_id in (select id from members) and ${within(sql, editionId, sql`c.created_at`, filters)}
    ), likes as (
      select profile_id, created_at from public.community_post_likes union all select profile_id, created_at from public.community_comment_likes
    ), posters as (select count(*) as posts from posts group by author_id order by 1 desc)
    select (select count(*) from posts)::int as posts,
           (select count(*) from comments where parent_id is null)::int as comments, (select count(*) from comments where parent_id is not null)::int as replies,
           (select count(*) from likes l where l.profile_id in (select id from members) and ${within(sql, editionId, sql`l.created_at`, filters)})::int as reactions,
           (select count(*) from posts where created_at <= ${now}::timestamptz - interval '48 hours')::int as settled,
           (select count(*) from posts where created_at <= ${now}::timestamptz - interval '48 hours' and answered is null)::int as unanswered,
           (select percentile_cont(0.5) within group (order by extract(epoch from answered - created_at) / 3600) from posts where answered is not null)::float as "hoursToAnswer",
           (select count(*) from posters)::int as posters, (select coalesce(sum(posts), 0) from (select posts from posters limit 5) top)::int as "topPosts"
  `;
  const { posters, topPosts, ...counts } = row!;
  return { ...counts, topFive: posters < RATE_MIN ? null : Math.round((topPosts / counts.posts) * 100) };
}

export type UpdateReach = {
  id: string; title: string; postedAt: Date;
  /** Ticket holders who opened Updates in the 7 days after it, or null when that wasn't recorded all along. */
  opened: number | null;
  /** Those 7 days aren't over. */
  open: boolean;
  reactions: number; comments: number;
};

/** The latest Updates posted on the filters' dates, and how many people each reached. */
export async function getUpdatesReach(sql: Db, editionId: number, filters: Dates, recording: Recording, now = new Date(), limit: number | null = 10): Promise<UpdateReach[]> {
  const rows = await sql<(UpdateReach & { kept: number | null })[]>`
    with members as materialized (select m.id, m.count_visits from (${ticketHolders(sql, editionId, filters.team)}) m),
    visits as materialized (
      select e.profile_id, e.at from public.analytics_events e
      where ${!recording.over} and e.edition_id = ${editionId} and e.name = 'page_viewed' and e.route = '/members/updates' and e.profile_id in (select id from members where count_visits)
    )
    select p.id, p.title, p.created_at as "postedAt", p.created_at > ${now}::timestamptz - interval '7 days' as open,
           (select count(distinct v.profile_id) from visits v where v.at >= p.created_at and v.at < p.created_at + interval '7 days')::int as opened,
           (select sum(t.people) from public.analytics_totals t where t.edition_id = ${editionId} and t.period = 'edition' and t.name = 'update_opened' and t.dimension = p.id::text and (${filters.team} or not t.team))::int as kept,
           (select count(*) from public.update_post_likes l where l.post_id = p.id and l.profile_id in (select id from members))::int as reactions,
           (select count(*) from public.update_comments c where c.post_id = p.id and c.author_id in (select id from members))::int as comments
    from public.update_posts p where ${within(sql, editionId, sql`p.created_at`, filters)}
    order by p.created_at desc limit ${limit}
  `;
  return rows.map(({ kept, ...row }) => ({ ...row, opened: recording.over ? kept : recording.since && row.postedAt >= recording.since ? row.opened : null }));
}

export type NotificationReach = { place: "community" | "updates"; sent: number; seen: number; hoursToSee: number | null };

/** Notifications about posts and comments, and how many were seen. Those about reports are left out. */
export async function getNotificationReach(sql: Db, editionId: number, filters: Dates): Promise<NotificationReach[]> {
  const rows = await sql<NotificationReach[]>`
    select case when n.update_post_id is not null or n.update_comment_id is not null then 'updates' else 'community' end as place,
           count(*)::int as sent, count(*) filter (where s.at is not null)::int as seen,
           (percentile_cont(0.5) within group (order by extract(epoch from s.at - n.created_at) / 3600) filter (where s.at is not null))::float as "hoursToSee"
    from public.notifications n cross join lateral (select least(n.seen_at, n.read_at) as at) s
    where n.kind in ('mention', 'everyone', 'comment', 'reply') and n.recipient_id in (select m.id from (${ticketHolders(sql, editionId, filters.team)}) m)
      and ${within(sql, editionId, sql`n.created_at`, filters)}
    group by 1
  `;
  return (["community", "updates"] as const).map((place) => rows.find((row) => row.place === place) ?? { place, sent: 0, seen: 0, hoursToSee: null });
}

/**
 * Keeps what can't be worked out once events are deleted: how many people only read Community, and
 * how many each Updates post reached. Replaces what was kept before. The team is counted apart.
 */
export async function storeCommunityTotals(sql: Db, edition: { id: number; year: number }, recording: Recording, now: Date) {
  const count = async (team: boolean) => {
    const whole = { from: null, to: null, team };
    const [part, updates] = [await getTakingPart(sql, edition.id, whole, recording, now), await getUpdatesReach(sql, edition.id, whole, recording, now, null)];
    return [
      { name: "community_read_only", dimension: "", people: part.readOnly },
      ...updates.map((u) => ({ name: "update_opened", dimension: u.id, people: u.opened })),
    ];
  };
  const [members, everyone] = [await count(false), await count(true)];
  // Nobody is both a member and on the team, so the team is the rest.
  const totals = everyone.flatMap((row, i) => (row.people === null ? [] : [
    { ...row, team: false, people: members[i]!.people! }, { ...row, team: true, people: row.people - members[i]!.people! },
  ]));
  await sql`delete from public.analytics_totals where edition_id = ${edition.id} and period = 'edition' and name in ('community_read_only', 'update_opened')`;
  await sql`
    insert into public.analytics_totals (edition_id, period, starts_on, name, dimension, team, events, people)
    select ${edition.id}, 'edition', make_date(${edition.year}::int, 1, 1), t.name, t.dimension, t.team, t.people, t.people
    from jsonb_to_recordset(${sql.json(totals)}) as t (name text, dimension text, team boolean, people integer)
  `;
}
