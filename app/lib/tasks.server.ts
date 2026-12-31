/**
 * The console's Tasks list in the database (docs/feature-admin-console.md → Tasks). Everyone with
 * a role has a list of the tasks they're responsible for; Admins can see every task. Flagging an
 * email in the team inbox makes it a task on the flagger's list.
 *
 * Callers pass who is looking as a `TaskViewer`; these functions check it themselves.
 */
import { queueAlert } from "./admin-alerts.server";
import { ADMIN_ROLE, type AdminTeam } from "./admin-roles";
import { inTransaction, type Db } from "./db.server";
import { ADMIN_TOPIC } from "./inbox";
import { isTeam, mentionsIn, teamMentions, type Mention } from "./mentions";
import { isResponsible, isTagged } from "./task-people.server";
import { threadsOf, type TaskInput, type Threaded } from "./tasks";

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
  /** Stands for a flagged email, even one the viewer can't see. */
  fromEmail: boolean;
  /** Its subject: what its email is filed under (app/lib/inbox.ts), or the one chosen for it. */
  topic: string | null;
  openedAt: Date;
  dueOn: string | null;
  inProgress: boolean;
  completedAt: Date | null;
  completedByName: string | null;
  people: TaskPerson[];
  /** Teams responsible as a whole, whoever is on them. */
  teams: AdminTeam[];
  comments: number;
  /** Other people's comments since the viewer last opened the task. */
  unread: number;
  /** The viewer has opened the task, or added it. Until then the list marks it as new. */
  seen: boolean;
};

export type TaskComment = {
  id: string;
  /** The comment that starts its thread, for a reply. */
  parentId: string | null;
  /** Null once the writer's account is deleted. */
  authorId: string | null;
  authorName: string;
  body: string;
  mentions: Mention[];
  onCompleting: boolean;
  createdAt: Date;
  /** When its writer last changed it, if they have. */
  editedAt: Date | null;
};

type OnTask = { taskId: string; taskTitle: string; taskCompleted: boolean };

export type TaggedComment = TaskComment & OnTask;

export type TaggedThread = Threaded<TaskComment> & OnTask;

const personName = (alias: string, users: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${users}.email, 'Someone')`;

/**
 * Everyone who holds a role and can still sign in: the people tasks and comments can tag, with the
 * teams each is on, which can be tagged as one.
 */
export async function listTaskPeople(db: Db): Promise<(TaskPerson & { teams: AdminTeam[] })[]> {
  return db<(TaskPerson & { teams: AdminTeam[] })[]>`
    select p.id::text as id, ${db.unsafe(personName("p", "u"))} as name,
           coalesce((select t.teams from public.admin_permissions t where t.profile_id = p.id and t.permission = ${ADMIN_ROLE}), '{}') as teams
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
  return isResponsible(db, db`${viewer.id}::uuid`);
}

/** The tasks someone can open: their list, every task for Admins, and tasks whose comments tag them. */
function canOpen(db: Db, viewer: TaskViewer) {
  return db`(
    ${viewer.isAdmin} or ${onMyList(db, viewer)}
    or exists (select 1 from public.admin_task_comments c where c.task_id = t.id and ${isTagged(db, db`${viewer.id}::uuid`)})
  )`;
}

/** The tasks someone can change, complete or reopen: their list, and every task for Admins. */
function canWork(db: Db, viewer: TaskViewer) {
  return db`(${viewer.isAdmin} or ${onMyList(db, viewer)})`;
}

/** A flagged email joined to its task. One under the inbox's Admin subject stays out for anyone who isn't an admin. */
const emailJoin = (db: Db, viewer: TaskViewer) =>
  db`left join public.inbox_threads th on th.id = t.thread_id and (${viewer.isAdmin} or th.topic <> ${ADMIN_TOPIC})`;

const taskColumns = (db: Db, viewer: TaskViewer) => db`
  t.id, t.title, th.id as "threadId", th.subject as "emailSubject", t.thread_id is not null as "fromEmail", coalesce(th.topic, t.topic) as topic, t.opened_at as "openedAt",
  to_char(t.due_on, 'YYYY-MM-DD') as "dueOn", t.in_progress as "inProgress", t.completed_at as "completedAt",
  case when t.completed_at is not null then ${db.unsafe(personName("cp", "cu"))} end as "completedByName",
  coalesce((
    select json_agg(json_build_object('id', pp.id, 'name', ${db.unsafe(personName("pp", "pu"))}) order by tp.added_at, pp.id)
    from public.admin_task_people tp join public.profiles pp on pp.id = tp.profile_id left join auth.users pu on pu.id = pp.id
    where tp.task_id = t.id
  ), '[]') as people, t.teams,
  (select count(*) from public.admin_task_comments c where c.task_id = t.id)::int as comments,
  (
    select count(*) from public.admin_task_comments c
    where c.task_id = t.id and c.author_id is distinct from ${viewer.id}::uuid and c.created_at > coalesce(
      (select r.seen_at from public.admin_task_reads r where r.task_id = t.id and r.profile_id = ${viewer.id}), '-infinity'
    )
  )::int as unread,
  (t.created_by is not distinct from ${viewer.id}::uuid or exists (
    select 1 from public.admin_task_reads r where r.task_id = t.id and r.profile_id = ${viewer.id}
  )) as seen
`;

/**
 * Someone's own tasks, or with `all` every task (Admins only; anyone else gets their own). Open
 * tasks come newest first; completed ones most recently completed first.
 */
export async function listTasks(db: Db, viewer: TaskViewer, all: boolean): Promise<{ open: TaskRow[]; completed: TaskRow[] }> {
  const which = all && viewer.isAdmin ? db`true` : onMyList(db, viewer);
  const rows = await db<TaskRow[]>`
    select ${taskColumns(db, viewer)}
    from public.admin_tasks t
    ${emailJoin(db, viewer)}
    left join public.profiles cp on cp.id = t.completed_by left join auth.users cu on cu.id = cp.id
    where ${which}
    order by (t.completed_at is null) desc, t.completed_at desc, t.opened_at desc, t.id
  `;
  return { open: rows.filter((r) => !r.completedAt), completed: rows.filter((r) => r.completedAt) };
}

/** The open tasks that joined someone's own list after `since`: given to them by name, or else to a team of theirs. */
export async function listNewTaskIds(db: Db, viewer: TaskViewer, since: Date): Promise<Set<string>> {
  const rows = await db<{ id: string }[]>`
    select t.id from public.admin_tasks t
    left join public.admin_task_people mine on mine.task_id = t.id and mine.profile_id = ${viewer.id}
    where t.completed_at is null and ${onMyList(db, viewer)} and coalesce(mine.added_at, t.teams_since, t.opened_at) > ${since}
  `;
  return new Set(rows.map((r) => r.id));
}

/** How many open tasks are on someone's own list, for the menu. */
export async function countMyOpenTasks(db: Db, viewer: TaskViewer): Promise<number> {
  const [row] = await db<{ n: number }[]>`
    select count(*)::int as n from public.admin_tasks t where t.completed_at is null and ${onMyList(db, viewer)}
  `;
  return row!.n;
}

/** A task someone can open, with whether they can work on it and it's on their list; null otherwise. */
export async function getTask(db: Db, taskId: string, viewer: TaskViewer): Promise<(TaskRow & { canWork: boolean; onList: boolean }) | null> {
  const [row] = await db<(TaskRow & { canWork: boolean; onList: boolean })[]>`
    select ${taskColumns(db, viewer)}, ${canWork(db, viewer)} as "canWork", ${onMyList(db, viewer)} as "onList"
    from public.admin_tasks t
    ${emailJoin(db, viewer)}
    left join public.profiles cp on cp.id = t.completed_by left join auth.users cu on cu.id = cp.id
    where t.id = ${taskId} and ${canOpen(db, viewer)}
  `;
  return row ?? null;
}

const commentColumns = (db: Db) => db`
  c.id, c.parent_id as "parentId", c.author_id as "authorId", ${db.unsafe(personName("ap", "au"))} as "authorName", c.body, c.mentions, c.on_completing as "onCompleting",
  c.created_at as "createdAt", c.edited_at as "editedAt"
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

/**
 * The viewer has opened the task, and seen its comments so far. The caller has checked they can
 * open it. A task with no comments yet is kept with `seen_at` at -infinity.
 */
export async function markTaskSeen(db: Db, taskId: string, viewerId: string): Promise<void> {
  await db`
    insert into public.admin_task_reads as r (profile_id, task_id, seen_at)
    select ${viewerId}::uuid, ${taskId}::uuid,
           coalesce((select max(c.created_at) from public.admin_task_comments c where c.task_id = ${taskId}), '-infinity')
    on conflict (profile_id, task_id) do update set seen_at = excluded.seen_at where r.seen_at < excluded.seen_at
  `;
}

/** The comments that tag someone, newest first. */
export async function listTaggedComments(db: Db, viewerId: string, limit = 50): Promise<TaggedComment[]> {
  return db<TaggedComment[]>`
    select ${commentColumns(db)}, t.id as "taskId", t.title as "taskTitle", t.completed_at is not null as "taskCompleted"
    from public.admin_task_comments c
    join public.admin_tasks t on t.id = c.task_id
    left join public.profiles ap on ap.id = c.author_id left join auth.users au on au.id = ap.id
    where ${isTagged(db, db`${viewerId}::uuid`)}
    order by c.created_at desc
    limit ${limit}
  `;
}

/**
 * The threads with a comment that tags someone, whole, so they can follow and answer the
 * conversation: their Tagged in comments list. The one that tagged them last comes first.
 */
export async function listTaggedThreads(db: Db, viewerId: string, limit = 50): Promise<TaggedThread[]> {
  const rows = await db<TaggedComment[]>`
    with threads as (
      select coalesce(c.parent_id, c.id) as id, max(c.created_at) as tagged_at
      from public.admin_task_comments c
      where ${isTagged(db, db`${viewerId}::uuid`)}
      group by 1
      order by tagged_at desc
      limit ${limit}
    )
    select ${commentColumns(db)}, t.id as "taskId", t.title as "taskTitle", t.completed_at is not null as "taskCompleted"
    from threads
    join public.admin_task_comments c on threads.id in (c.id, c.parent_id)
    join public.admin_tasks t on t.id = c.task_id
    left join public.profiles ap on ap.id = c.author_id left join auth.users au on au.id = ap.id
    order by threads.tagged_at desc, c.created_at
  `;
  return threadsOf(rows);
}

/**
 * The tagged people whose "@Name" is still in `body`, from the ids posted, among `people`, and
 * the teams `body` tags.
 */
export function resolveTaskMentions(body: string, ids: string[], people: readonly TaskPerson[]): Mention[] {
  const posted = new Set(ids);
  const found = mentionsIn(body, people.filter((p) => posted.has(p.id)).map(({ id, name }) => ({ id, name })));
  return [...teamMentions(body), ...found];
}

/** Everyone responsible for a task now, by name or through a team. */
async function listResponsible(db: Db, taskId: string): Promise<string[]> {
  const rows = await db<{ id: string }[]>`
    select p.id from public.profiles p, public.admin_tasks t where t.id = ${taskId} and ${isResponsible(db, db`p.id`)}
  `;
  return rows.map((p) => p.id);
}

/** Keeps who a comment tags by name. Teams are kept only in `mentions`, since who is on them changes. */
async function saveNamedTags(db: Db, commentId: string, authorId: string, mentions: Mention[]) {
  const named = mentions.filter((m) => !isTeam(m.id) && m.id !== authorId);
  if (named.length) {
    await db`insert into public.admin_task_comment_tags ${db(named.map((m) => ({ comment_id: commentId, profile_id: m.id })))} on conflict do nothing`;
  }
}

/** Everyone a comment tags now, by name or through a team. */
async function listTagged(db: Db, commentId: string): Promise<string[]> {
  const rows = await db<{ id: string }[]>`
    select p.id from public.profiles p, public.admin_task_comments c where c.id = ${commentId} and ${isTagged(db, db`p.id`)}
  `;
  return rows.map((p) => p.id);
}

async function insertComment(db: Db, taskId: string, authorId: string, body: string, mentions: Mention[], onCompleting: boolean, parentId: string | null = null) {
  const [comment] = await db<{ id: string }[]>`
    insert into public.admin_task_comments (task_id, parent_id, author_id, body, mentions, on_completing)
    values (${taskId}, ${parentId}, ${authorId}, ${body}, ${db.json(mentions)}, ${onCompleting})
    returning id
  `;
  await saveNamedTags(db, comment!.id, authorId, mentions);
  const taggedIds = await listTagged(db, comment!.id);
  const about = { event: comment!.id, actor: authorId, taskCommentId: comment!.id };
  await queueAlert(db, "task_tagged", { ...about, to: taggedIds });
  // Completing with a note is told as completing. Someone tagged hears of the tag, not both.
  if (onCompleting) return;
  const others = (await listResponsible(db, taskId)).filter((id) => !taggedIds.includes(id));
  await queueAlert(db, "task_comment", { ...about, to: others });
}

/** Tells people they've been given a task, unless they took it themselves. */
async function tellAssigned(db: Db, taskId: string, by: string, people: string[]) {
  await queueAlert(db, "task_assigned", { event: `${taskId}:${crypto.randomUUID()}`, actor: by, to: people, taskId });
}

async function addPeople(db: Db, taskId: string, people: string[]) {
  if (people.length) await db`insert into public.admin_task_people ${db(people.map((p) => ({ task_id: taskId, profile_id: p })))} on conflict do nothing`;
}

/**
 * Adds a task, opened now, with its people and, when written, a first comment. The caller has
 * checked the people hold roles. Returns its id.
 */
export async function createTask(db: Db, viewerId: string, task: TaskInput, comment?: { body: string; mentions: Mention[] }): Promise<string> {
  const [row] = await db<{ id: string }[]>`
    insert into public.admin_tasks (title, due_on, created_by, teams, topic) values (${task.title}, ${task.dueOn}, ${viewerId}, ${task.teams ?? []}::text[], ${task.topic ?? null}) returning id
  `;
  await addPeople(db, row!.id, task.people);
  await tellAssigned(db, row!.id, viewerId, await listResponsible(db, row!.id));
  if (comment?.body) await insertComment(db, row!.id, viewerId, comment.body, comment.mentions, false);
  return row!.id;
}

/** Changes a task's name, people, teams, subject and due date. Answers whether the viewer could. A form that didn't offer teams or a subject leaves them. */
export async function updateTask(db: Db, taskId: string, viewer: TaskViewer, task: TaskInput): Promise<boolean> {
  const before = await listResponsible(db, taskId);
  const rows = await db`
    update public.admin_tasks t set title = ${task.title}, due_on = ${task.dueOn}, teams = coalesce(${task.teams ?? null}::text[], t.teams),
      teams_since = case when ${task.teams ?? []}::text[] <@ t.teams then t.teams_since else clock_timestamp() end,
      topic = ${task.topic === undefined ? db`t.topic` : task.topic}
    where t.id = ${taskId} and ${canWork(db, viewer)}
    returning t.id
  `;
  if (!rows.length) return false;
  await db`delete from public.admin_task_people where task_id = ${taskId} and profile_id <> all (${task.people}::uuid[])`;
  await addPeople(db, taskId, task.people);
  const added = (await listResponsible(db, taskId)).filter((id) => !before.includes(id));
  await tellAssigned(db, taskId, viewer.id, added);
  return true;
}

/**
 * Adds a comment to a task the viewer can open, or with `replyTo` a reply to one of its comments;
 * a reply to a reply joins its thread. Answers whether they could, and that comment is still there.
 */
export async function addComment(db: Db, taskId: string, viewer: TaskViewer, body: string, mentions: Mention[], replyTo: string | null = null): Promise<boolean> {
  return inTransaction(db, async (tx) => {
    const [task] = await tx`select t.id from public.admin_tasks t where t.id = ${taskId} and ${canOpen(tx, viewer)}`;
    if (!task) return false;
    let thread: string | null = null;
    if (replyTo) {
      const [answered] = await tx<{ thread: string }[]>`
        select coalesce(parent_id, id) as thread from public.admin_task_comments where id = ${replyTo} and task_id = ${taskId}
      `;
      // Held until the reply is in, so the thread can't be deleted in between.
      const [held] = answered ? await tx`select id from public.admin_task_comments where id = ${answered.thread} for key share` : [];
      if (!held) return false;
      thread = answered!.thread;
    }
    await insertComment(tx, taskId, viewer.id, body, mentions, false, thread);
    return true;
  });
}

/**
 * Changes the viewer's own comment on a task they can open, and whom it tags. Tells only those it
 * newly tags. Answers whether it was theirs and still there.
 */
export async function editComment(db: Db, taskId: string, commentId: string, viewer: TaskViewer, body: string, mentions: Mention[]): Promise<boolean> {
  return inTransaction(db, async (tx) => {
    const [mine] = await tx`
      select cm.id from public.admin_task_comments cm join public.admin_tasks t on t.id = cm.task_id
      where cm.id = ${commentId} and cm.task_id = ${taskId} and cm.author_id = ${viewer.id} and ${canOpen(tx, viewer)}
      for update of cm
    `;
    if (!mine) return false;
    const before = await listTagged(tx, commentId);
    await tx`
      update public.admin_task_comments set body = ${body}, mentions = ${tx.json(mentions)}, edited_at = clock_timestamp() where id = ${commentId}
    `;
    await tx`delete from public.admin_task_comment_tags where comment_id = ${commentId}`;
    await saveNamedTags(tx, commentId, viewer.id, mentions);
    const added = (await listTagged(tx, commentId)).filter((id) => !before.includes(id));
    await queueAlert(tx, "task_tagged", { event: commentId, actor: viewer.id, taskCommentId: commentId, to: added });
    return true;
  });
}

/** Deletes the viewer's own comment on a task they can open, with any replies to it. Answers whether it was theirs and still there. */
export async function deleteComment(db: Db, taskId: string, commentId: string, viewer: TaskViewer): Promise<boolean> {
  const rows = await db`
    delete from public.admin_task_comments cm using public.admin_tasks t
    where t.id = cm.task_id and cm.id = ${commentId} and cm.task_id = ${taskId} and cm.author_id = ${viewer.id} and ${canOpen(db, viewer)}
    returning cm.id
  `;
  return rows.length > 0;
}

/**
 * Deletes a task, open or completed, with its comments, for everyone on it. A flagged email stays
 * in the inbox without its flag. Answers whether the viewer could.
 */
export async function deleteTask(db: Db, taskId: string, viewer: TaskViewer): Promise<boolean> {
  const rows = await db`delete from public.admin_tasks t where t.id = ${taskId} and ${canWork(db, viewer)} returning t.id`;
  return rows.length > 0;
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
