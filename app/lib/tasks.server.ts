/**
 * The console's Tasks list in the database (docs/feature-admin-console.md → Tasks). Everyone with
 * a role has a list of the tasks they're responsible for; Admins can see every task. Flagging an
 * email in the team inbox makes it a task on the flagger's list.
 *
 * Callers pass who is looking as a `TaskViewer`; these functions check it themselves.
 */
import { queueAlert } from "./admin-alerts.server";
import { ADMIN_ROLE } from "./admin-roles";
import type { Db } from "./db.server";
import { ADMIN_TOPIC } from "./inbox";
import { mentionsIn, ORGANIZING_TEAM, organizingTeamMention, type Mention } from "./mentions";
import type { TaskInput } from "./tasks";

export type TaskPerson = { id: string; name: string };

/** The signed-in person and what their roles let them see. */
export type TaskViewer = {
  id: string;
  /** Holds the Admin role: sees and works on every task. */
  isAdmin: boolean;
  /** Can read the team inbox, so a flagged email's task links to it. */
  canInbox: boolean;
};

export type TaskRow = {
  id: string;
  title: string;
  threadId: string | null;
  emailSubject: string | null;
  openedAt: Date;
  dueOn: string | null;
  inProgress: boolean;
  completedAt: Date | null;
  completedByName: string | null;
  people: TaskPerson[];
  comments: number;
};

export type TaskComment = {
  id: string;
  authorName: string;
  body: string;
  mentions: Mention[];
  onCompleting: boolean;
  createdAt: Date;
};

export type TaggedComment = TaskComment & { taskId: string; taskTitle: string; taskCompleted: boolean };

const personName = (alias: string, users: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${users}.email, 'Someone')`;

/**
 * Everyone who holds a role and can still sign in: the people tasks and comments can tag, with who
 * is on the Organizing Team, which can be tagged as one.
 */
export async function listTaskPeople(db: Db): Promise<(TaskPerson & { organizing: boolean })[]> {
  return db<(TaskPerson & { organizing: boolean })[]>`
    select p.id::text as id, ${db.unsafe(personName("p", "u"))} as name,
           bool_or(a.permission = ${ADMIN_ROLE} and 'organizing' = any (a.teams)) as organizing
    from public.admin_permissions a
    join public.profiles p on p.id = a.profile_id
    left join auth.users u on u.id = p.id
    where p.deactivated_at is null
    group by p.id, u.email
    order by name
  `;
}

/** The tasks on someone's own list, as SQL on `t`: those they're responsible for. */
function onMyList(db: Db, viewer: TaskViewer) {
  return db`exists (select 1 from public.admin_task_people tp where tp.task_id = t.id and tp.profile_id = ${viewer.id})`;
}

/** The tasks someone can open: their list, every task for Admins, and tasks whose comments tag them. */
function canOpen(db: Db, viewer: TaskViewer) {
  return db`(
    ${viewer.isAdmin} or ${onMyList(db, viewer)}
    or exists (
      select 1 from public.admin_task_comments c join public.admin_task_comment_tags g on g.comment_id = c.id
      where c.task_id = t.id and g.profile_id = ${viewer.id}
    )
  )`;
}

/** The tasks someone can change, complete or reopen: their list, and every task for Admins. */
function canWork(db: Db, viewer: TaskViewer) {
  return db`(${viewer.isAdmin} or ${onMyList(db, viewer)})`;
}

/** A flagged email joined to its task. One under the inbox's Admin subject stays out for anyone who isn't an admin. */
const emailJoin = (db: Db, viewer: TaskViewer) =>
  db`left join public.inbox_threads th on th.id = t.thread_id and (${viewer.isAdmin} or th.topic <> ${ADMIN_TOPIC})`;

const taskColumns = (db: Db) => db`
  t.id, t.title, th.id as "threadId", th.subject as "emailSubject", t.opened_at as "openedAt",
  to_char(t.due_on, 'YYYY-MM-DD') as "dueOn", t.in_progress as "inProgress", t.completed_at as "completedAt",
  case when t.completed_at is not null then ${db.unsafe(personName("cp", "cu"))} end as "completedByName",
  coalesce((
    select json_agg(json_build_object('id', pp.id, 'name', ${db.unsafe(personName("pp", "pu"))}) order by tp.added_at, pp.id)
    from public.admin_task_people tp join public.profiles pp on pp.id = tp.profile_id left join auth.users pu on pu.id = pp.id
    where tp.task_id = t.id
  ), '[]') as people,
  (select count(*) from public.admin_task_comments c where c.task_id = t.id)::int as comments
`;

/**
 * Someone's own tasks, or with `all` every task (Admins only; anyone else gets their own). Open
 * tasks come newest first; completed ones most recently completed first.
 */
export async function listTasks(db: Db, viewer: TaskViewer, all: boolean): Promise<{ open: TaskRow[]; completed: TaskRow[] }> {
  const which = all && viewer.isAdmin ? db`true` : onMyList(db, viewer);
  const rows = await db<TaskRow[]>`
    select ${taskColumns(db)}
    from public.admin_tasks t
    ${emailJoin(db, viewer)}
    left join public.profiles cp on cp.id = t.completed_by left join auth.users cu on cu.id = cp.id
    where ${which}
    order by (t.completed_at is null) desc, t.completed_at desc, t.opened_at desc, t.id
  `;
  return { open: rows.filter((r) => !r.completedAt), completed: rows.filter((r) => r.completedAt) };
}

/** How many open tasks are on someone's own list, for the menu. */
export async function countMyOpenTasks(db: Db, viewer: TaskViewer): Promise<number> {
  const [row] = await db<{ n: number }[]>`
    select count(*)::int as n from public.admin_tasks t where t.completed_at is null and ${onMyList(db, viewer)}
  `;
  return row!.n;
}

/** A task someone can open, with whether they can work on it; null otherwise. */
export async function getTask(db: Db, taskId: string, viewer: TaskViewer): Promise<(TaskRow & { canWork: boolean }) | null> {
  const [row] = await db<(TaskRow & { canWork: boolean })[]>`
    select ${taskColumns(db)}, ${canWork(db, viewer)} as "canWork"
    from public.admin_tasks t
    ${emailJoin(db, viewer)}
    left join public.profiles cp on cp.id = t.completed_by left join auth.users cu on cu.id = cp.id
    where t.id = ${taskId} and ${canOpen(db, viewer)}
  `;
  return row ?? null;
}

const commentColumns = (db: Db) => db`
  c.id, ${db.unsafe(personName("ap", "au"))} as "authorName", c.body, c.mentions, c.on_completing as "onCompleting", c.created_at as "createdAt"
`;

/** A task's comments, oldest first. The caller has checked the viewer can open the task. */
export async function listComments(db: Db, taskId: string): Promise<TaskComment[]> {
  return db<TaskComment[]>`
    select ${commentColumns(db)}
    from public.admin_task_comments c
    left join public.profiles ap on ap.id = c.author_id left join auth.users au on au.id = ap.id
    where c.task_id = ${taskId}
    order by c.created_at
  `;
}

/** The comments that tag someone, newest first: their Tagged in comments list. */
export async function listTaggedComments(db: Db, viewerId: string, limit = 50): Promise<TaggedComment[]> {
  return db<TaggedComment[]>`
    select ${commentColumns(db)}, t.id as "taskId", t.title as "taskTitle", t.completed_at is not null as "taskCompleted"
    from public.admin_task_comment_tags g
    join public.admin_task_comments c on c.id = g.comment_id
    join public.admin_tasks t on t.id = c.task_id
    left join public.profiles ap on ap.id = c.author_id left join auth.users au on au.id = ap.id
    where g.profile_id = ${viewerId}
    order by c.created_at desc
    limit ${limit}
  `;
}

/**
 * The tagged people whose "@Name" is still in `body`, from the ids posted, among `people`, and the
 * Organizing Team when `body` tags it.
 */
export function resolveTaskMentions(body: string, ids: string[], people: readonly TaskPerson[]): Mention[] {
  const posted = new Set(ids);
  const found = mentionsIn(body, people.filter((p) => posted.has(p.id)).map(({ id, name }) => ({ id, name })));
  const team = organizingTeamMention(body);
  return team ? [team, ...found] : found;
}

/** The people `mentions` tag, each once: those named, and everyone now on the Organizing Team when it's tagged. */
async function taggedPeople(db: Db, mentions: Mention[]): Promise<string[]> {
  const named = mentions.filter((m) => m.id !== ORGANIZING_TEAM.id).map((m) => m.id);
  if (named.length === mentions.length) return named;
  const team = (await listTaskPeople(db)).filter((p) => p.organizing).map((p) => p.id);
  return [...new Set([...named, ...team])];
}

async function insertComment(db: Db, taskId: string, authorId: string, body: string, mentions: Mention[], onCompleting: boolean) {
  const [comment] = await db<{ id: string }[]>`
    insert into public.admin_task_comments (task_id, author_id, body, mentions, on_completing)
    values (${taskId}, ${authorId}, ${body}, ${db.json(mentions)}, ${onCompleting})
    returning id
  `;
  const taggedIds = (await taggedPeople(db, mentions)).filter((id) => id !== authorId);
  if (taggedIds.length) {
    await db`insert into public.admin_task_comment_tags ${db(taggedIds.map((id) => ({ comment_id: comment!.id, profile_id: id })))} on conflict do nothing`;
  }
  const about = { event: comment!.id, actor: authorId, taskCommentId: comment!.id };
  await queueAlert(db, "task_tagged", { ...about, to: taggedIds });
  // Completing with a note is told as completing. Someone tagged hears of the tag, not both.
  if (onCompleting) return;
  const others = await db<{ id: string }[]>`
    select profile_id as id from public.admin_task_people where task_id = ${taskId} and not (profile_id = any (${taggedIds}::uuid[]))
  `;
  await queueAlert(db, "task_comment", { ...about, to: others.map((p) => p.id) });
}

/** Tells people they've been given a task, unless they took it themselves. */
async function tellAssigned(db: Db, taskId: string, by: string, people: string[]) {
  await queueAlert(db, "task_assigned", { event: `${taskId}:${crypto.randomUUID()}`, actor: by, to: people, taskId });
}

/**
 * Adds a task, opened now, with its people and, when written, a first comment. The caller has
 * checked the people hold roles. Returns its id.
 */
export async function createTask(db: Db, viewerId: string, task: TaskInput, comment?: { body: string; mentions: Mention[] }): Promise<string> {
  const [row] = await db<{ id: string }[]>`
    insert into public.admin_tasks (title, due_on, created_by) values (${task.title}, ${task.dueOn}, ${viewerId}) returning id
  `;
  await db`insert into public.admin_task_people ${db(task.people.map((p) => ({ task_id: row!.id, profile_id: p })))}`;
  await tellAssigned(db, row!.id, viewerId, task.people);
  if (comment?.body) await insertComment(db, row!.id, viewerId, comment.body, comment.mentions, false);
  return row!.id;
}

/** Changes a task's name, people and due date. Answers whether the viewer could. */
export async function updateTask(db: Db, taskId: string, viewer: TaskViewer, task: TaskInput): Promise<boolean> {
  const rows = await db`
    update public.admin_tasks t set title = ${task.title}, due_on = ${task.dueOn}
    where t.id = ${taskId} and ${canWork(db, viewer)}
    returning t.id
  `;
  if (!rows.length) return false;
  await db`delete from public.admin_task_people where task_id = ${taskId} and profile_id not in ${db(task.people)}`;
  const added = await db<{ id: string }[]>`
    insert into public.admin_task_people ${db(task.people.map((p) => ({ task_id: taskId, profile_id: p })))}
    on conflict do nothing returning profile_id as id
  `;
  await tellAssigned(db, taskId, viewer.id, added.map((p) => p.id));
  return true;
}

/** Adds a comment to a task the viewer can open. Answers whether they could. */
export async function addComment(db: Db, taskId: string, viewer: TaskViewer, body: string, mentions: Mention[]): Promise<boolean> {
  const [task] = await db`select t.id from public.admin_tasks t where t.id = ${taskId} and ${canOpen(db, viewer)}`;
  if (!task) return false;
  await insertComment(db, taskId, viewer.id, body, mentions, false);
  return true;
}

/**
 * Completes an open task for everyone on it, dated now, keeping any last comment. Answers
 * whether it was the viewer's to complete and still open.
 */
export async function completeTask(db: Db, taskId: string, viewer: TaskViewer, note?: { body: string; mentions: Mention[] }): Promise<boolean> {
  const rows = await db<{ id: string; createdBy: string | null }[]>`
    update public.admin_tasks t set completed_at = now(), completed_by = ${viewer.id}
    where t.id = ${taskId} and t.completed_at is null and ${canWork(db, viewer)}
    returning t.id, t.created_by as "createdBy"
  `;
  if (!rows.length) return false;
  if (rows[0]!.createdBy) {
    await queueAlert(db, "task_completed", { event: `${taskId}:${crypto.randomUUID()}`, actor: viewer.id, to: [rows[0]!.createdBy], taskId });
  }
  if (note?.body) await insertComment(db, taskId, viewer.id, note.body, note.mentions, true);
  return true;
}

/**
 * Marks a task Open or In progress, which brings a completed one back among the open ones.
 * Answers whether the viewer could.
 */
export async function setTaskStatus(db: Db, taskId: string, viewer: TaskViewer, status: "open" | "in_progress"): Promise<boolean> {
  const rows = await db`
    update public.admin_tasks t set in_progress = ${status === "in_progress"}, completed_at = null, completed_by = null
    where t.id = ${taskId} and ${canWork(db, viewer)}
    returning t.id
  `;
  return rows.length > 0;
}

// --- Flagged emails ---------------------------------------------------------------------------

export type EmailFlag = { taskId: string; open: boolean };

/** The tasks of the given inbox threads that have one, by thread id. Callers check inbox access. */
export async function listEmailFlags(db: Db, threadIds: string[]): Promise<Record<string, EmailFlag>> {
  if (!threadIds.length) return {};
  const rows = await db<(EmailFlag & { threadId: string })[]>`
    select thread_id as "threadId", id as "taskId", completed_at is null as open
    from public.admin_tasks where thread_id in ${db(threadIds)}
  `;
  return Object.fromEntries(rows.map(({ threadId, ...flag }) => [threadId, flag]));
}

/**
 * Flags an email: makes it a task, "Email from" its sender and opened when it came in, on the
 * flagger's list. Flagging one whose task is completed opens it again. Callers check inbox access.
 * Returns the task's id, or null for an unknown thread.
 */
export async function flagEmail(db: Db, threadId: string, viewerId: string): Promise<string | null> {
  const [task] = await db<{ id: string }[]>`
    insert into public.admin_tasks (title, thread_id, opened_at, created_by)
    select left('Email from ' || coalesce(correspondent_name, correspondent_email), 200), id, created_at, ${viewerId}
    from public.inbox_threads where id = ${threadId}
    on conflict (thread_id) do update set completed_at = null, completed_by = null, in_progress = false
    returning id
  `;
  if (!task) return null;
  await db`insert into public.admin_task_people (task_id, profile_id) values (${task.id}, ${viewerId}) on conflict do nothing`;
  return task.id;
}

/**
 * Takes the flag off an email: erases its open task, comments included, if the viewer can work on
 * it. Answers whether it went.
 */
export async function unflagEmail(db: Db, threadId: string, viewer: TaskViewer): Promise<boolean> {
  const rows = await db`
    delete from public.admin_tasks t where t.thread_id = ${threadId} and t.completed_at is null and ${canWork(db, viewer)}
    returning t.id
  `;
  return rows.length > 0;
}
