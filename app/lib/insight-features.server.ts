/**
 * What the Features page counts (docs/feature-analytics.md → Features, Views of the Members area):
 * how many of the people who could use each feature do, and which view of the Members area people
 * see, phones and computers always apart.
 */
import type { Db } from "~/lib/db.server";
import { EXPERIENCES, type Experience } from "~/lib/experience";
import type { Recording } from "~/lib/insight-funnels.server";
import { shownGroup, type InsightFilters } from "~/lib/insights";

// --- Views -------------------------------------------------------------------------------------

/** A phone is a screen that isn't offered Immersive; a computer is every wider one, tablets included (page-view.ts). */
export const DEVICES = ["phone", "desktop"] as const;
export type Device = (typeof DEVICES)[number];

export type ViewUse = {
  view: Experience;
  /** People who saw the Members area this way, or null when there are too few to show. */
  people: number | null;
  /** People who picked it on the slider, likewise. */
  chose: number | null;
};
/**
 * One kind of screen's views. The two kinds are never added together. `people` is everyone who saw
 * any view there, or null when they're too few to show, or only the totals are left, which don't say.
 */
export type DeviceViews = { people: number | null; views: ViewUse[] };

const offered = (device: Device) => EXPERIENCES.filter((view) => device === "desktop" || view !== "immersive");

/** Who saw and chose each view, on phones and on computers. */
export async function getViews(sql: Db, editionId: number, filters: InsightFilters, recording: Recording): Promise<Record<Device, DeviceViews>> {
  type Row = { name: string; device: Device; view: Experience | null; people: number };
  // Someone who used two views is in both, so the people on a kind of screen are counted on their own.
  const rows = recording.over
    ? await sql<Row[]>`
        select name, split_part(dimension, ':', 3) as device, split_part(dimension, ':', 2) as view, sum(people)::int as people from public.analytics_totals
        where edition_id = ${editionId} and period = 'edition' and name in ('page_viewed', 'experience_chosen') and dimension like 'view:%:%' and (${filters.team} or not team)
        group by 1, 2, 3
      `
    : await sql<Row[]>`
        -- One row a person first, which is far quicker than counting distinct people in every event.
        with seen as (
          select distinct e.name, case when e.props->>'width' = 'small' then 'phone' else 'desktop' end as device, e.props->>'view' as view, e.profile_id
          from public.analytics_events e
          where e.edition_id = ${editionId} and e.name in ('page_viewed', 'experience_chosen') and e.props ? 'view' and e.props ? 'width' and e.profile_id is not null
            and (${filters.from}::timestamptz is null or e.at >= ${filters.from}) and (${filters.to}::timestamptz is null or e.at < ${filters.to})
        )
        select name, device, view, count(distinct profile_id)::int as people from seen
        where ${filters.team} or not exists (select 1 from public.admin_permissions a where a.profile_id = seen.profile_id)
        group by grouping sets ((name, device, view), (name, device))
      `;
  const people = (name: string, device: Device, view: Experience | null) => rows.find((r) => r.name === name && r.device === device && r.view === view)?.people ?? 0;
  const on = (device: Device): DeviceViews => ({
    people: recording.over ? null : shownGroup(people("page_viewed", device, null)),
    views: offered(device).map((view) => ({
      view,
      people: shownGroup(people("page_viewed", device, view)),
      chose: shownGroup(people("experience_chosen", device, view)),
    })),
  });
  return { phone: on("phone"), desktop: on("desktop") };
}

// --- Features ----------------------------------------------------------------------------------

export type FeatureUse = {
  key: string;
  label: string;
  /** Who could use it, such as "ticket holders". */
  who: string;
  counts: string;
  /** Null when it needs events and none are recorded, or its total wasn't kept. */
  used: number | null;
  /** Null once events are deleted, since the kept totals don't say who could. */
  could: number | null;
  /** People in the last 7 days and the 7 before. Null when nothing says when. */
  week: { now: number; before: number } | null;
};

type FeatureText = Pick<FeatureUse, "key" | "label" | "counts">;
/** Features whose own tables say who uses them. */
const STORED: (FeatureText & { of: "members" | "hosts" | "harvesters" })[] = [
  { key: "profile", label: "Profile filled in", of: "members", counts: "Has a headline, bio, picture, link or keyword." },
  { key: "project", label: "Project on a profile", of: "members", counts: "Has at least one project." },
  { key: "layout", label: "Schedule layout picked", of: "members", counts: "Has picked List, 3 Day or Monthly." },
  { key: "zone", label: "Time zone picked", of: "members", counts: "Has picked a time zone in Settings or on the schedule." },
  { key: "invites", label: "Calendar invites", of: "members", counts: "Has a session's Google Calendar invite now." },
  { key: "email", label: "Email choices changed", of: "members", counts: "Has different email notifications from the ones everyone starts with." },
  { key: "repeating", label: "Repeating sessions", of: "hosts", counts: "Has a session on more than one date." },
  { key: "co_hosts", label: "Co-hosts", of: "hosts", counts: "Has a co-host on a session." },
  { key: "photo", label: "Session photo", of: "hosts", counts: "Has a photo on a session." },
  { key: "voice", label: "Voice note", of: "harvesters", counts: "Sent a voice note with their Session Participant Feedback." },
];
const WHO = { members: "ticket holders", hosts: "people who saved a session", harvesters: "people who sent a harvest" };

/** Features only events can count. `dimension` is the group in the daily totals, or null when its people aren't kept. */
const RECORDED: (FeatureText & { event: string; route?: string; view?: string; anyFilter?: true; dimension?: string | null })[] = [
  { key: "schedule", label: "Schedule", event: "page_viewed", route: "/members/schedule", counts: "Opened the page." },
  { key: "mine", label: "My Schedule", event: "schedule_filtered", view: "mine", dimension: "view:mine", counts: "Chose My Schedule on the schedule." },
  { key: "hosting_view", label: "Hosting view of the schedule", event: "schedule_filtered", view: "hosting", dimension: "view:hosting", counts: "Chose Hosting on the schedule." },
  { key: "filters", label: "Schedule search and filters", event: "schedule_filtered", anyFilter: true, dimension: null, counts: "Searched the schedule or chose a filter." },
  { key: "subscribe", label: "Calendar subscription", event: "calendar_subscribe_chosen", counts: "Chose a way to subscribe. The app can't see whether they finished." },
  { key: "updates", label: "Announcements", event: "page_viewed", route: "/members/updates", counts: "Opened the page." },
  { key: "community", label: "Community Discussions", event: "page_viewed", route: "/members/community", counts: "Opened the page." },
  { key: "chats", label: "Private chats", event: "page_viewed", route: "/members/chats", counts: "Opened the list of chats." },
  { key: "content", label: "Content", event: "page_viewed", route: "/members/content", counts: "Opened the page." },
  { key: "people", label: "Members", event: "page_viewed", route: "/members/people", counts: "Opened the page." },
  { key: "search", label: "Members page's Filter", event: "member_search", counts: "Ran a search." },
  { key: "profiles", label: "Other members' profiles", event: "page_viewed", route: "/members/people/:profileId", counts: "Opened a profile. Whose isn't recorded." },
  { key: "matches", label: "My matches", event: "page_viewed", route: "/members/people/matches", counts: "Opened the tab." },
  { key: "map", label: "Network map", event: "page_viewed", route: "/members/people/map", counts: "Opened the tab." },
  { key: "stitchfest", label: "Stitchfest", event: "page_viewed", route: "/members/stitchfest", counts: "Opened the page." },
];

/** People with a working account, without the team's unless asked. */
export const activePeople = (sql: Db, team: boolean) => sql`
  select p.* from public.profiles p
  where p.deactivated_at is null and (${team} or not exists (select 1 from public.admin_permissions a where a.profile_id = p.id))
`;
/** People with a ticket to the edition, without the team's unless asked. */
export const ticketHolders = (sql: Db, editionId: number, team: boolean) => sql`
  select p.* from (${activePeople(sql, team)}) p
  where exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${editionId} and t.status in ('paid', 'comp'))
`;

/** Each feature with who could use it and who has, in the order above. Recorded ones follow the filters' dates; the rest are as things stand now. */
export async function getFeatures(sql: Db, editionId: number, filters: InsightFilters, recording: Recording, now = new Date()): Promise<FeatureUse[]> {
  const [people, members] = [activePeople(sql, filters.team), ticketHolders(sql, editionId, filters.team)];
  const [[stored], recorded] = await Promise.all([
    sql<Record<string, number>[]>`
      with members as (${members}),
      own as (select s.* from public.sessions s join (${people}) p on p.id = s.created_by where s.edition_id = ${editionId}),
      harvests as (select v.* from public.session_harvests v join public.sessions s on s.id = v.session_id join (${people}) p on p.id = v.profile_id where s.edition_id = ${editionId})
      select
        (select count(*) from members)::int as members,
        (select count(distinct created_by) from own)::int as hosts,
        (select count(distinct profile_id) from harvests)::int as harvesters,
        (select count(*) from members m where m.headline is not null or m.bio is not null or m.avatar_key is not null
           or exists (select 1 from public.profile_links l where l.profile_id = m.id) or exists (select 1 from public.profile_keywords k where k.profile_id = m.id))::int as profile,
        (select count(*) from members m where exists (select 1 from public.profile_projects r where r.profile_id = m.id))::int as project,
        (select count(*) from members where schedule_layout is not null)::int as layout,
        (select count(*) from members where time_zone is not null)::int as zone,
        (select count(*) from members m where exists (
           select 1 from public.calendar_events c join public.sessions s on s.id = c.session_id where c.profile_id = m.id and s.edition_id = ${editionId}))::int as invites,
        (select count(*) from members where not email_notifications or not (email_notify @> '{update_post}' and email_notify <@ '{update_post}'))::int as email,
        (select count(distinct created_by) from own where series_id is not null)::int as repeating,
        (select count(distinct created_by) from own where exists (select 1 from public.session_hosts h where h.session_id = own.id and h.role = 'co-host'))::int as co_hosts,
        (select count(distinct created_by) from own where image_key is not null)::int as photo,
        (select count(distinct profile_id) from harvests where voice_note_key is not null)::int as voice
    `,
    recording.over ? keptFeatures(sql, editionId, filters) : recording.since ? recordedFeatures(sql, editionId, filters, now) : null,
  ]);
  return [
    ...RECORDED.map(({ key, label, counts }): FeatureUse => {
      const use = recorded?.uses.get(key);
      return { key, label, counts, who: WHO.members, used: use?.used ?? null, could: recorded?.could ?? null, week: use?.week ?? null };
    }),
    ...STORED.map(({ key, label, counts, of }): FeatureUse => ({ key, label, counts, who: WHO[of], used: stored![key]!, could: stored![of]!, week: null })),
  ];
}

type RecordedUse = { could: number | null; uses: Map<string, { used: number | null; week: FeatureUse["week"] }> };

async function recordedFeatures(sql: Db, editionId: number, filters: InsightFilters, now: Date): Promise<RecordedUse> {
  const defs = RECORDED.map(({ key, event, route, view, anyFilter }) => ({ key, event, route: route ?? null, view: view ?? null, any_filter: anyFilter ?? false }));
  const rows = await sql<{ key: string; could: number; used: number; week: number; before: number }[]>`
    with members as materialized (select m.id from (${ticketHolders(sql, editionId, filters.team)}) m where m.count_visits),
    -- A row for each thing a person did, far fewer than their events.
    did as materialized (
      select e.profile_id, e.name, e.route, e.props->>'view' as view, jsonb_array_length(coalesce(e.props->'filters', '[]')) > 0 as filtered,
             bool_or((${filters.from}::timestamptz is null or e.at >= ${filters.from}) and (${filters.to}::timestamptz is null or e.at < ${filters.to})) as used,
             bool_or(e.at > ${now}::timestamptz - interval '7 days') as week,
             bool_or(e.at > ${now}::timestamptz - interval '14 days' and e.at <= ${now}::timestamptz - interval '7 days') as before
      from public.analytics_events e
      where e.edition_id = ${editionId} and e.profile_id in (select id from members) group by 1, 2, 3, 4, 5
    )
    select d.key, (select count(*) from members)::int as could,
           count(distinct did.profile_id) filter (where did.used)::int as used,
           count(distinct did.profile_id) filter (where did.week)::int as week,
           count(distinct did.profile_id) filter (where did.before)::int as before
    from jsonb_to_recordset(${sql.json(defs)}) as d (key text, event text, route text, view text, any_filter boolean)
    left join did on did.name = d.event and (d.route is null or did.route = d.route) and (d.view is null or did.view = d.view) and (not d.any_filter or did.filtered)
    group by d.key
  `;
  return { could: rows[0]!.could, uses: new Map(rows.map((r) => [r.key, { used: r.used, week: { now: r.week, before: r.before } }])) };
}

/** What the daily totals kept, once the events themselves are deleted. */
async function keptFeatures(sql: Db, editionId: number, filters: InsightFilters): Promise<RecordedUse> {
  const rows = await sql<{ name: string; route: string; dimension: string; people: number }[]>`
    select name, route, dimension, sum(people)::int as people from public.analytics_totals
    where edition_id = ${editionId} and period = 'edition' and (${filters.team} or not team) group by 1, 2, 3
  `;
  const people = (event: string, route: string, dimension: string) => rows.find((r) => r.name === event && r.route === route && r.dimension === dimension)?.people ?? 0;
  return {
    could: null,
    uses: new Map(RECORDED.map((f) => [f.key, { used: f.dimension === null ? null : people(f.event, f.route ?? "", f.dimension ?? ""), week: null }])),
  };
}

