import type { Db } from "~/lib/db.server";
import { CO_CREATION_TITLE } from "~/lib/co-creation";
import { FIRST_VISIT_DAYS, VISIT_GAP_MINUTES, widgetOrder, type WidgetKey } from "~/lib/dashboard";
import { isCurrentMember, joinedAt } from "~/lib/profiles.server";
import { unseenPost } from "~/lib/updates.server";

const name = (alias: string) => `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), 'A member')`;

/** How many announcements, new sessions, new members and co-creation meetings a box lists. */
const SHOWN = 3;
/** The most sessions looked at for what's on now. */
const SOON = 24;

/**
 * Records that the member has opened Members home and returns when their last visit ended, or
 * null on their first. A load more than an hour after the one before starts a new visit, so
 * moving around the Members area doesn't empty the dashboard.
 */
export async function startHomeVisit(sql: Db, userId: string): Promise<Date | null> {
  const [row] = await sql<{ previous: Date | null }[]>`
    update public.profiles set
      previous_visit_at = case when home_seen_at < now() - make_interval(mins => ${VISIT_GAP_MINUTES}) then home_seen_at else previous_visit_at end,
      home_seen_at = now()
    where id = ${userId}
    returning previous_visit_at as previous
  `;
  return row?.previous ?? null;
}

/** The member's boxes in their order. */
export async function getWidgetOrder(sql: Db, userId: string): Promise<WidgetKey[]> {
  const [row] = await sql<{ widgets: string[] | null }[]>`select dashboard_widgets as widgets from public.profiles where id = ${userId}`;
  return widgetOrder(row?.widgets);
}

/** Saves the member's boxes in their order; the ones left out are hidden. */
export async function saveWidgetOrder(sql: Db, userId: string, order: readonly string[]): Promise<WidgetKey[]> {
  const widgets = widgetOrder(order);
  await sql`update public.profiles set dashboard_widgets = ${widgets} where id = ${userId}`;
  return widgets;
}

export type DashboardItem = { id: string; text: string; who?: string; at: Date; href: string };

/** A session on now or coming up, with what its card's button needs. */
export type SoonSession = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  hosts: string[];
  mine: "registered" | "hosting" | null;
  /** Whether it has a meeting to join online. The address itself never reaches the page. */
  hasMeetingLink: boolean;
};

export type Dashboard = {
  /** When the visit before this one ended; null on the first, when "since" is the past week. */
  since: Date | null;
  /** Others' announcements since the member last opened that page, however many visits ago that was. */
  announcements: { items: DashboardItem[]; total: number };
  newSessions: { items: DashboardItem[]; total: number };
  joined: { items: DashboardItem[]; total: number };
  soon: SoonSession[];
  /** Co-creation meetings coming up, known by their titles (app/lib/co-creation.ts). */
  meetings: DashboardItem[];
  /** How much is new behind Immersive's doorways that no box lists. */
  counts: { content: number; posts: number };
};

/**
 * What the dashboard shows the member, with what's new since `since`. Everything here is open to
 * every member: published sessions, announcements and Community posts, and current members listed on
 * the Members page.
 */
export async function getDashboard(sql: Db, userId: string, editionId: number | null, previous: Date | null, now = new Date()): Promise<Dashboard> {
  const since = previous ?? new Date(now.getTime() - FIRST_VISIT_DAYS * 864e5);
  const hosts = sql`
    coalesce((select array_agg(${sql.unsafe(name("p"))} order by h.role = 'co-host', p.first_name)
      from public.session_hosts h join public.profiles p on p.id = h.profile_id where h.session_id = s.id), '{}')
  `;
  const newMember = sql`p.id <> ${userId} and p.show_in_directory and ${sql.unsafe(isCurrentMember("p"))} and ${sql.unsafe(joinedAt("p"))} > ${since}`;
  type Counted<T> = T & { total: number };
  const counted = <T extends { total: number }>(rows: T[]) => ({ items: rows.map(({ total: _, ...item }) => item), total: rows[0]?.total ?? 0 });

  const [announcements, newSessions, joined, soon, meetings, [counts]] = await Promise.all([
    sql<Counted<DashboardItem>[]>`
      select p.id, p.title as text, p.created_at as at, '/members/updates#post-' || p.id as href, count(*) over ()::int as total
      from public.update_posts p
      where ${unseenPost(sql, userId)}
      order by p.created_at desc limit ${SHOWN}
    `,
    editionId === null ? [] : sql<Counted<DashboardItem & { hosts: string[] }>[]>`
      select s.id, s.title as text, s.starts_at as at, '/members/schedule/' || s.id as href, ${hosts} as hosts, count(*) over ()::int as total
      from public.sessions s
      where s.edition_id = ${editionId} and s.published and s.created_at > ${since} and s.ends_at > ${now}
        and not exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${userId})
      order by s.created_at desc, s.starts_at limit ${SHOWN}
    `,
    sql<Counted<DashboardItem>[]>`
      select p.id, ${sql.unsafe(name("p"))} as text, ${sql.unsafe(joinedAt("p"))} as at, '/members/people/' || p.id as href, count(*) over ()::int as total
      from public.profiles p
      where ${newMember}
      order by at desc, p.id limit ${SHOWN}
    `,
    editionId === null ? [] : sql<SoonSession[]>`
      select s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", ${hosts} as hosts,
        case when exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${userId}) then 'hosting'
             when exists (select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${userId} and r.status = 'registered') then 'registered'
        end as mine,
        s.meeting_link is not null and not ('in_person' = any(s.session_types)) as "hasMeetingLink"
      from public.sessions s
      where s.edition_id = ${editionId} and s.published and s.ends_at > ${now}
      order by s.starts_at, s.id limit ${SOON}
    `,
    editionId === null ? [] : sql<DashboardItem[]>`
      select s.id, s.title as text, s.starts_at as at, '/members/schedule/' || s.id as href
      from public.sessions s
      where s.edition_id = ${editionId} and s.published and s.ends_at > ${now} and s.title ~* ${CO_CREATION_TITLE}
      order by s.starts_at, s.id limit ${SHOWN}
    `,
    sql<{ content: number; posts: number }[]>`
      select
        (select count(*)::int from public.session_content c join public.sessions s on s.id = c.session_id
          where s.edition_id = ${editionId} and s.published and s.ends_at <= ${now} and c.submitted_at > ${since}) as content,
        (select count(*)::int from public.community_posts p where p.created_at > ${since} and p.author_id <> ${userId}) as posts
    `,
  ]);
  const sessions = counted(newSessions);
  return {
    since: previous,
    announcements: counted(announcements),
    newSessions: { ...sessions, items: sessions.items.map(({ hosts: with_, ...item }) => ({ ...item, who: with_.length ? `with ${with_.join(", ")}` : undefined })) },
    joined: counted(joined),
    soon,
    meetings,
    counts: counts ?? { content: 0, posts: 0 },
  };
}
