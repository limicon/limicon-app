/**
 * Counting the console's badges and keeping each person's choice of them (app/lib/admin-badges.ts).
 * Callers pass the viewer's own privileges, so nothing their roles don't cover is counted or saved.
 */
import { badgesFor, shownBadges, type BadgeCounts, type BadgeKey, type BadgePage } from "./admin-badges";
import type { Privilege } from "./admin-roles";
import { countWaitingSuggestions } from "./co-creation.server";
import type { Db } from "./db.server";
import { countNewDiscussions } from "./discussions.server";
import { countSubmissions } from "./feedback.server";
import { countOpenIncidents } from "./incidents.server";
import { countUnread } from "./inbox.server";
import { getAttentionFacts } from "./insight-attention.server";
import { getFunnel, getRecording } from "./insight-funnels.server";
import { needsAttention } from "./insights";
import { countOpenReports } from "./reports.server";
import { countStitchApplications } from "./stitchfest.server";
import { taskAccess } from "./tasks";
import { countMyOpenTasks } from "./tasks.server";
import { countUrgent } from "./urgent.server";

type Viewer = { id: string; privileges: ReadonlySet<Privilege> };

/** The badges that show for someone. */
export async function getShownBadges(db: Db, viewer: Viewer): Promise<Set<BadgeKey>> {
  const rows = await db<{ badge: string; shown: boolean }[]>`select badge, shown from public.admin_badge_choices where profile_id = ${viewer.id}`;
  return shownBadges(viewer.privileges, new Map(rows.map((row) => [row.badge, row.shown])));
}

/** Saves which of the badges someone's roles cover are on. One that counts what's new starts from now when it's turned on. */
export async function saveShownBadges(db: Db, viewer: Viewer, ticked: ReadonlySet<string>): Promise<void> {
  const before = await getShownBadges(db, viewer);
  const offered = badgesFor(viewer.privileges).filter((badge) => !badge.always);
  const started = offered.filter((badge) => ticked.has(badge.key) && !before.has(badge.key)).flatMap((badge) => badge.pages ?? []);
  // The times go first, so a badge is never on without one.
  if (started.length) await markBadgePagesSeen(db, viewer.id, started);
  await db`
    insert into public.admin_badge_choices (profile_id, badge, shown)
    select ${viewer.id}, badge, badge = any (${[...ticked]}::text[]) from unnest(${offered.map((badge) => badge.key)}::text[]) as badge
    on conflict (profile_id, badge) do update set shown = excluded.shown
  `;
}

/** Records that someone has just opened these pages, so what's there no longer counts as new. */
export async function markBadgePagesSeen(db: Db, viewerId: string, pages: readonly BadgePage[]): Promise<void> {
  await db`
    insert into public.admin_badge_seen (profile_id, page) select ${viewerId}, page from unnest(${[...pages]}::text[]) as page
    on conflict (profile_id, page) do update set seen_at = now()
  `;
}

/** When someone last opened each page whose badge counts what's new. */
export async function getBadgeSeen(db: Db, viewerId: string): Promise<Partial<Record<BadgePage, Date>>> {
  const rows = await db<{ page: BadgePage; seenAt: Date }[]>`select page, seen_at as "seenAt" from public.admin_badge_seen where profile_id = ${viewerId}`;
  return Object.fromEntries(rows.map((row) => [row.page, row.seenAt]));
}

/**
 * The number on each badge in `shown`, except Insights', which takes too long to hold up every page
 * (`countInsightsAttention`). `opening` is the page the viewer is opening, if its badge starts again.
 */
export async function countBadges(db: Db, viewer: Viewer, shown: ReadonlySet<BadgeKey>, editionId: number | null, opening: BadgePage | null): Promise<BadgeCounts> {
  const countsNew = badgesFor(viewer.privileges).filter((badge) => badge.pages && shown.has(badge.key));
  if (opening && countsNew.some((badge) => badge.pages!.includes(opening))) await markBadgePagesSeen(db, viewer.id, [opening]);
  const seen = countsNew.length ? await getBadgeSeen(db, viewer.id) : {};
  const feedback = { host: 0, harvest: 0 };
  const counting: { [K in BadgeKey]?: () => Promise<number> } = {
    urgent: () => countUrgent(db, viewer.id, editionId),
    tasks: () => countMyOpenTasks(db, { id: viewer.id, ...taskAccess(viewer.privileges) }),
    discussions: () => countNewDiscussions(db, viewer.id),
    emails: () => countUnread(db, viewer.id),
    incidents: () => countOpenIncidents(db, viewer.id),
    reports: () => countOpenReports(db, viewer.id),
    users: () => (seen.users ? countNewUsers(db, viewer.id, seen.users) : Promise.resolve(0)),
    ...(editionId !== null && {
      co_creation: () => countWaitingSuggestions(db, editionId),
      stitchfest: () => countStitchApplications(db, editionId).then((count) => count.pending),
      feedback: () => countSubmissions(db, editionId, { host: seen.host, harvest: seen.harvest }).then(({ host, harvest }) => {
        Object.assign(feedback, { host, harvest });
        return host + harvest;
      }),
      content: () => countSubmissions(db, editionId, { content: seen.content }).then((count) => count.content),
      sessions: () => (seen.sessions ? countNewSessions(db, editionId, seen.sessions) : Promise.resolve(0)),
    }),
  };
  const entries = await Promise.all([...shown].map(async (key) => [key, (await counting[key]?.()) ?? 0] as const));
  return { ...Object.fromEntries(entries), ...feedback };
}

/** How many things Insights' Summary lists under Needs attention, before any of its filters. */
export async function countInsightsAttention(db: Db, editionId: number): Promise<number> {
  const recording = await getRecording(db, editionId);
  if (recording.over) return 0;
  const { funnel } = await getFunnel(db, "registration", editionId, { from: null, to: null, team: false }, recording);
  return needsAttention(await getAttentionFacts(db, editionId, false, recording, funnel)).length;
}

/** Accounts made since `since`, other than the viewer's own and deactivated ones. */
async function countNewUsers(db: Db, viewerId: string, since: Date): Promise<number> {
  const [row] = await db<{ count: number }[]>`
    select count(*)::int as count from public.profiles where created_at > ${since} and deactivated_at is null and id <> ${viewerId}
  `;
  return row!.count;
}

/**
 * Sessions on the calendar now that were first put there since `since`. The change log says when,
 * and a session from before the log counts from when it was made. A repeating session is one, new
 * only while its first date is, so dates added to it later don't count.
 */
async function countNewSessions(db: Db, editionId: number, since: Date): Promise<number> {
  const [row] = await db<{ count: number }[]>`
    select count(*)::int as count from (
      select 1 from public.sessions s
      cross join lateral (
        select coalesce(min(l.at), s.created_at) as at from public.change_log l
        where l.table_name = 'sessions' and l.row_id = s.id::text and l.new_row->>'published' = 'true'
      ) published
      where s.edition_id = ${editionId} and s.published
      group by coalesce(s.series_id, s.id) having min(published.at) > ${since}
    ) fresh
  `;
  return row!.count;
}
