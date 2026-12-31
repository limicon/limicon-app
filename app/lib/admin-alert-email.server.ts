/**
 * What the console's emails and phone notifications to role holders say, read from the database as they're sent, so one
 * that's been dealt with, or that the person may no longer see, isn't sent
 * (docs/feature-admin-console.md → Settings).
 */
import { UPDATE_ITEMS, type AlertKey, type Update, type UpdatePart } from "./admin-alerts";
import { stillWants, type AlertChannel } from "./admin-alerts.server";
import { getPrivileges } from "./admin-roles.server";
import type { Db } from "./db.server";
import { listNewDiscussions } from "./discussions.server";
import { excerpt } from "./excerpt";
import { threadStatus } from "./inbox";
import { getThread, listNewThreadIds, listThreads } from "./inbox.server";
import { countOpenIncidents } from "./incidents.server";
import { countOpenReports } from "./reports.server";
import { dueUrgency, formatDay, taskAccess, todayIn } from "./tasks";
import { getTask, listNewTaskIds, listTaggedComments, listTasks } from "./tasks.server";

export type AlertRow = {
  alert: string | null;
  profileId: string;
  aboutProfileId: string | null;
  taskId: string | null;
  taskCommentId: string | null;
  threadId: string | null;
  reportId: string | null;
  incidentId: string | null;
  sessionId: string | null;
  ticketId: number | null;
  discussionPostId: string | null;
  discussionCommentId: string | null;
};

/** An alert's wording: what happened, a line about it, and where to see it. */
export type AlertWords = { what: string; details: string; path: string };

async function nameOf(db: Db, profileId: string | null): Promise<string> {
  if (!profileId) return "Someone";
  const [row] = await db<{ name: string | null }[]>`
    select nullif(trim(concat_ws(' ', first_name, last_name)), '') as name from public.profiles where id = ${profileId}
  `;
  return row?.name ?? "Someone";
}

/** One alert's wording, or null when it shouldn't be sent any more. */
export async function alertWords(db: Db, row: AlertRow, channel: AlertChannel = "email"): Promise<AlertWords | null> {
  const alert = row.alert as AlertKey;
  if (!(await stillWants(db, row.profileId, alert, channel))) return null;
  const viewer = { id: row.profileId, ...taskAccess(await getPrivileges(db, row.profileId)) };
  const actor = await nameOf(db, row.aboutProfileId);

  switch (alert) {
    case "task_assigned":
    case "task_due":
    case "task_completed": {
      const task = row.taskId ? await getTask(db, row.taskId, viewer) : null;
      if (!task) return null;
      const path = `/admin/tasks/${task.id}`;
      if (alert === "task_completed") return task.completedAt ? { what: `${actor} completed a task you added`, details: task.title, path } : null;
      if (task.completedAt || !task.onList) return null;
      return { what: alert === "task_due" ? "A task of yours is due today" : `${actor} gave you a task`, details: task.title, path };
    }
    case "task_tagged":
    case "task_comment": {
      const [comment] = await db<{ taskId: string; body: string }[]>`
        select task_id as "taskId", body from public.admin_task_comments where id = ${row.taskCommentId}
      `;
      const task = comment && (await getTask(db, comment.taskId, viewer));
      if (!comment || !task) return null;
      return {
        what: alert === "task_tagged" ? `${actor} tagged you on the task “${task.title}”` : `${actor} commented on the task “${task.title}”`,
        details: `“${excerpt(comment.body)}”`,
        path: `/admin/tasks/${task.id}`,
      };
    }
    case "inbox_new":
    case "inbox_handed": {
      // getThread answers nothing for an email the person may not see, such as one under Admin.
      const thread = row.threadId ? await getThread(db, row.threadId, row.profileId) : null;
      if (!thread || thread.deletedAt || thread.repliedAt) return null;
      if (alert === "inbox_new" && thread.readAt) return null;
      const from = thread.correspondentName ?? thread.correspondentEmail;
      return { what: alert === "inbox_new" ? `New email from ${from}` : `${actor} handed you an email from ${from}`, details: thread.subject, path: `/admin/inbox/${thread.id}` };
    }
    case "incident_new": {
      const [open] = await db`
        select 1 from public.incident_reports where id = ${row.incidentId} and addressed_at is null and not (${row.profileId}::uuid = any (hidden_from))
      `;
      return open ? { what: "A member filed an incident report", details: "Read it, and say how it was addressed, in the console.", path: "/admin/incidents" } : null;
    }
    case "report_new": {
      const [open] = await db`select 1 from public.community_reports where id = ${row.reportId} and addressed_at is null and subject_id is distinct from ${row.profileId}::uuid`;
      return open ? { what: "A member reported something in Community Discussions", details: "Read it, and say how it was addressed, in the console.", path: "/admin/reports" } : null;
    }
    case "host_support": {
      const [session] = await db<{ title: string }[]>`select title from public.sessions where id = ${row.sessionId}`;
      return session ? { what: `${actor} reported tension or asked for support`, details: `After hosting ${session.title}`, path: "/admin/forms/submissions/host" } : null;
    }
    case "discussion_tagged":
    case "discussion_reply":
    case "discussion_any": {
      const [item] = await db<{ body: string; commented: boolean; seen: boolean; ignored: boolean; named: boolean }[]>`
        select coalesce(c.body, p.body) as body, c.id is not null as commented, coalesce(dr.seen_at >= coalesce(c.created_at, p.created_at), false) as seen,
               coalesce(dr.ignored, false) as ignored, coalesce(c.mentions, p.mentions) @> ${db.json([{ id: row.profileId }] as never)} as named
        from public.discussion_posts p
        left join public.discussion_comments c on c.id = ${row.discussionCommentId}
        left join public.discussion_reads dr on dr.post_id = p.id and dr.profile_id = ${row.profileId}
        where p.id = ${row.discussionPostId}
      `;
      if (!item || item.seen || (item.ignored && !item.named)) return null;
      const did = { discussion_tagged: "tagged you", discussion_reply: "answered you", discussion_any: item.commented ? "commented" : "posted" }[alert];
      return { what: `${actor} ${did} in Discussions`, details: item.body ? `“${excerpt(item.body)}”` : "A picture", path: `/admin/discussions?post=${row.discussionPostId}` };
    }
    case "ticket_sold": {
      const [ticket] = await db<{ year: number }[]>`
        select e.year from public.tickets t join public.editions e on e.id = t.edition_id where t.id = ${row.ticketId} and t.status = 'paid'
      `;
      return ticket ? { what: `${actor} bought a ticket`, details: `Limicon ${ticket.year}`, path: "/admin/users" } : null;
    }
    default:
      return null;
  }
}

/**
 * Everything that needs someone now, for their scheduled update: their open tasks, the comments
 * that tag them, what they haven't seen in Discussions, the emails in their inbox that need
 * attention, reports nobody has addressed, and their unread Members area notifications. A task
 * that's overdue, or due today or tomorrow, is listed as that and nowhere else. Of the rest, what
 * reached them since the update before is new and what was there already is ongoing; a tag is only
 * ever new. Null when nothing needs them, or they've turned scheduled updates off or lost their roles.
 */
export async function readUpdate(db: Db, profileId: string): Promise<Update | null> {
  const [settings] = await db<{ since: Date; zone: string }[]>`
    select coalesce(s.previous_update_at, s.last_update_at) as since, coalesce(p.time_zone, s.time_zone) as zone
    from public.admin_email_settings s join public.profiles p on p.id = s.profile_id
    where s.profile_id = ${profileId} and s.scheduled
  `;
  const privileges = await getPrivileges(db, profileId);
  if (!settings || privileges.size === 0) return null;
  const { since } = settings;
  const viewer = { id: profileId, ...taskAccess(privileges) };
  const isAdmin = privileges.has("admin");
  const today = todayIn(settings.zone);

  const [{ open }, newTasks, tagged, talk, threads, newThreads, incidents, newIncidents, reports, newReports, [unread]] = await Promise.all([
    listTasks(db, viewer, false),
    listNewTaskIds(db, viewer, since),
    listTaggedComments(db, profileId),
    privileges.has("organizing") ? listNewDiscussions(db, profileId, since) : [],
    viewer.canInbox ? listThreads(db, { viewer: profileId, folder: "inbox", all: false }) : [],
    viewer.canInbox ? listNewThreadIds(db, profileId, since) : new Set<string>(),
    isAdmin ? countOpenIncidents(db, profileId) : 0,
    isAdmin ? countOpenIncidents(db, profileId, since) : 0,
    isAdmin ? countOpenReports(db, profileId) : 0,
    isAdmin ? countOpenReports(db, profileId, since) : 0,
    db<{ count: number; recent: number }[]>`
      select count(*)::int as count, (count(*) filter (where created_at > ${since}))::int as recent from public.notifications
      where recipient_id = ${profileId} and read_at is null and kind in ('mention', 'everyone', 'comment', 'reply')
    `,
  ]);

  // By date, then those without one.
  const tasks = [...open].sort((a, b) => (a.dueOn ?? "9999").localeCompare(b.dueOn ?? "9999"));
  const tags = tagged.filter((c) => !c.taskCompleted && new Date(c.createdAt) > since);
  const emails = threads.filter((t) => threadStatus(t) === "unread");

  const part = <T,>(title: string | null, path: string, list: T[], item: (value: T) => string): UpdatePart => ({
    title, path, count: list.length, items: list.slice(0, UPDATE_ITEMS).map(item),
  });
  const some = (parts: UpdatePart[]) => parts.filter((p) => p.count > 0);
  const urgency = (t: { dueOn: string | null }) => dueUrgency(t.dueOn, today);

  const section = (isNew: boolean): UpdatePart[] => {
    const counted = (title: string, path: string, all: number, recent: number): UpdatePart => ({ title, path, count: isNew ? recent : all - recent, items: [] });
    const posts = talk.map((d) => ({ ...d, count: isNew ? d.recent : d.fresh - d.recent })).filter((d) => d.count > 0);
    return some([
      part("Your open tasks", "/admin/tasks", tasks.filter((t) => !urgency(t) && newTasks.has(t.id) === isNew), (t) =>
        t.dueOn ? `${t.title} (due ${formatDay(t.dueOn)})` : t.title),
      part("Comments that tag you", "/admin/tasks", isNew ? tags : [], (c) => `${c.authorName} on ${c.taskTitle}: “${excerpt(c.body)}”`),
      {
        ...part("Discussions", "/admin/discussions", posts, (d) => `${d.author}: “${excerpt(d.body) || "A picture"}” (${d.count} ${isNew ? "new" : "unread"})`),
        count: posts.reduce((sum, d) => sum + d.count, 0),
      },
      part("Emails that need attention", "/admin/inbox", emails.filter((t) => newThreads.has(t.id) === isNew), (t) => `${t.correspondentName ?? t.correspondentEmail}: ${t.subject}`),
      counted("Incident reports to address", "/admin/incidents", incidents, newIncidents),
      counted("Community Discussions reports to address", "/admin/reports", reports, newReports),
      counted("Unread notifications in the Members area", "/members", unread!.count, unread!.recent),
    ]);
  };
  const update: Update = {
    Overdue: some([part(null, "/admin/tasks", tasks.filter((t) => urgency(t) === "overdue"), (t) => `${t.title} (was due ${formatDay(t.dueOn!)})`)]),
    "Due Soon": some([part(null, "/admin/tasks", tasks.filter((t) => urgency(t) === "soon"), (t) => `${t.title} (due ${t.dueOn === today ? "today" : "tomorrow"})`)]),
    New: section(true),
    Ongoing: section(false),
  };
  return Object.values(update).some((parts) => parts.length) ? update : null;
}
