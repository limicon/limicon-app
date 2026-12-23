import type { Db } from "~/lib/db.server";
import { FIRST_VISIT_DAYS, VISIT_GAP_MINUTES, widgetOrder, type WidgetKey } from "~/lib/dashboard";
import { isCurrentMember } from "~/lib/profiles.server";

const name = (alias: string) => `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), 'A member')`;

/** How many items a widget lists, and how many new members Who joined shows before "and more". */
const SHOWN = 5;
const PEOPLE_SHOWN = 6;

/**
 * Records that the member has opened Members home and returns when their last visit ended, or
 * null on their first. A load more than an hour after the one before starts a new visit, so
 * moving around the Members area doesn't empty the widgets.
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

/** The member's widgets in their order. */
export async function getWidgetOrder(sql: Db, userId: string): Promise<WidgetKey[]> {
  const [row] = await sql<{ widgets: string[] | null }[]>`select dashboard_widgets as widgets from public.profiles where id = ${userId}`;
  return widgetOrder(row?.widgets);
}

/** Saves the member's widgets in their order; the ones left out are hidden. */
export async function saveWidgetOrder(sql: Db, userId: string, order: readonly string[]): Promise<WidgetKey[]> {
  const widgets = widgetOrder(order);
  await sql`update public.profiles set dashboard_widgets = ${widgets} where id = ${userId}`;
  return widgets;
}

export type DashboardItem = { id: string; text: string; who?: string; at: Date; href: string; going?: boolean };

export type Dashboard = {
  /** When the visit before this one ended; null on the first, when the widgets show the past week. */
  since: Date | null;
  updates: DashboardItem[];
  upcoming: DashboardItem[];
  newSessions: DashboardItem[];
  content: DashboardItem[];
  mentions: DashboardItem[];
  posts: DashboardItem[];
  joined: { items: DashboardItem[]; total: number };
};

/**
 * What's new for the member since `since`, for each widget. Everything here is open to every
 * member: published sessions, Updates and Community posts, current members listed under All
 * members, notifications addressed to them, and content from sessions that have ended. A
 * recording for its session's participants only is named but stays shut on the Content page.
 */
export async function getDashboard(sql: Db, userId: string, editionId: number | null, previous: Date | null, now = new Date()): Promise<Dashboard> {
  const since = previous ?? new Date(now.getTime() - FIRST_VISIT_DAYS * 864e5);
  const dayAhead = new Date(now.getTime() + 864e5);
  const sessions = (where: ReturnType<typeof sql>) => editionId === null
    ? Promise.resolve([])
    : sql<(DashboardItem & { hosts: string[] })[]>`
        select s.id, s.title as text, s.starts_at as at, '/members/schedule/' || s.id as href,
          (mine.profile_id is not null or hosting.profile_id is not null) as going,
          coalesce((select array_agg(${sql.unsafe(name("p"))} order by h.role = 'co-host', p.first_name)
            from public.session_hosts h join public.profiles p on p.id = h.profile_id where h.session_id = s.id), '{}') as hosts
        from public.sessions s
        left join public.session_rsvps mine on mine.session_id = s.id and mine.profile_id = ${userId}
        left join public.session_hosts hosting on hosting.session_id = s.id and hosting.profile_id = ${userId}
        where s.edition_id = ${editionId} and s.published and ${where}
        order by s.starts_at
        limit ${SHOWN}
      `;
  const withHosts = (rows: (DashboardItem & { hosts: string[] })[]) =>
    rows.map(({ hosts, ...item }) => ({ ...item, who: hosts.length ? `with ${hosts.join(", ")}` : undefined }));

  const [updates, upcoming, newSessions, content, mentions, posts, joined, joinedCount] = await Promise.all([
    sql<DashboardItem[]>`
      select p.id, p.title as text, p.created_at as at, '/members/updates#post-' || p.id as href
      from public.update_posts p
      where p.created_at > ${since} and p.author_id is distinct from ${userId}
      order by p.created_at desc limit ${SHOWN}
    `,
    sessions(sql`s.starts_at >= ${now} and s.starts_at < ${dayAhead}`),
    sessions(sql`s.created_at > ${since} and s.ends_at > ${now}`),
    editionId === null ? Promise.resolve([]) : sql<DashboardItem[]>`
      select c.session_id || ':' || c.profile_id as id, s.title as text, c.submitted_at as at,
        '/members/content#content-' || s.id as href
      from public.session_content c join public.sessions s on s.id = c.session_id
      where s.edition_id = ${editionId} and s.published and s.ends_at <= ${now} and c.submitted_at > ${since}
      order by c.submitted_at desc limit ${SHOWN}
    `,
    sql<DashboardItem[]>`
      select n.id::text as id, ${sql.unsafe(name("a"))} as who, n.kind as text, n.created_at as at,
        case when n.update_post_id is not null then '/members/updates#post-' || n.update_post_id
             else '/members/community?post=' || n.post_id end as href
      from public.notifications n left join public.profiles a on a.id = n.actor_id
      where n.recipient_id = ${userId} and n.kind in ('mention', 'everyone', 'comment', 'reply') and n.created_at > ${since}
        and (n.post_id is not null or n.update_post_id is not null)
      order by n.created_at desc limit ${SHOWN}
    `,
    sql<DashboardItem[]>`
      select p.id, ${sql.unsafe(name("a"))} as who, left(p.body, 140) as text, p.created_at as at, '/members/community?post=' || p.id as href
      from public.community_posts p join public.profiles a on a.id = p.author_id
      where p.created_at > ${since} and p.author_id <> ${userId}
      order by p.created_at desc limit ${SHOWN}
    `,
    sql<DashboardItem[]>`
      select p.id, ${sql.unsafe(name("p"))} as text, j.at, '/members/people/' || p.id as href
      from public.profiles p
      join lateral (select min(t.created_at) as at from public.tickets t where t.profile_id = p.id and t.edition_id = ${editionId}) j on true
      where j.at > ${since} and p.id <> ${userId} and p.show_in_directory and ${sql.unsafe(isCurrentMember("p"))}
      order by j.at desc limit ${PEOPLE_SHOWN}
    `,
    sql<{ count: number }[]>`
      select count(*)::int as count
      from public.profiles p
      where p.id <> ${userId} and p.show_in_directory and ${sql.unsafe(isCurrentMember("p"))}
        and (select min(t.created_at) from public.tickets t where t.profile_id = p.id and t.edition_id = ${editionId}) > ${since}
    `,
  ]);
  return {
    since: previous,
    updates,
    upcoming: withHosts(upcoming),
    newSessions: withHosts(newSessions),
    content,
    mentions,
    posts,
    joined: { items: joined, total: joinedCount[0]?.count ?? 0 },
  };
}
