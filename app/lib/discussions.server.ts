/**
 * The Organizing Team's discussions in the database (docs/feature-admin-console.md → Discussions).
 * Callers check the viewer is on the team (the `organizing` privilege).
 */
import type { Fragment } from "postgres";

import { queueAlert } from "./admin-alerts.server";
import { ADMIN_ROLE } from "./admin-roles";
import { docJson, LIKES, reactionsTo } from "./community.server";
import type { Db } from "./db.server";
import { DISCUSSION_PAGE } from "./discussions";
import { EVERYONE, mentionsEveryone, mentionsIn, type Mention } from "./mentions";
import { queuePhoneAlerts } from "./phone-alerts.server";
import type { Reactions } from "./reactions";
import type { RichDoc } from "./rich-text";
import type { TaskInput } from "./tasks";
import { createTask } from "./tasks.server";

type Item = {
  id: string;
  /** Null once the author's account is deleted. */
  authorId: string | null;
  authorName: string;
  authorAvatarKey: string | null;
  body: string;
  doc: RichDoc | null;
  mentions: Mention[];
  imageKey: string | null;
  createdAt: Date;
  editedAt: Date | null;
  reactions: Reactions;
  /** The tasks made from it, oldest first. */
  tasks: { id: string; title: string; done: boolean }[];
};

export type DiscussionComment = Item & { parentId: string | null };
export type DiscussionThread = DiscussionComment & { replies: DiscussionComment[] };
export type Discussion = Item & {
  threads: DiscussionThread[];
  commentCount: number;
  /** The viewer has seen everything up to here. */
  since: Date;
  /** How much is new to them: of an ignored post, only what tags them by name. */
  fresh: number;
  ignored: boolean;
};

export type Content = { body: string; doc: RichDoc | null; imageKey: string | null; mentions: Mention[] };

const name = (alias: string) => `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), 'Someone')`;

/** Whether the role row `a` is an admin's on the Organizing Team, as SQL. */
const organizes = (db: Db) => db`(a.permission = ${ADMIN_ROLE} and 'organizing' = any (a.teams))`;

/** Everyone on the Organizing Team who can still sign in: who can be tagged. */
export async function listDiscussionPeople(db: Db): Promise<Mention[]> {
  return db<Mention[]>`
    select p.id, trim(concat_ws(' ', p.first_name, p.last_name)) as name
    from public.profiles p join public.admin_permissions a on a.profile_id = p.id and ${organizes(db)}
    where p.deactivated_at is null and trim(concat_ws(' ', p.first_name, p.last_name)) <> ''
    order by lower(p.first_name), lower(p.last_name), p.id
  `;
}

/** The mentions to store with `body`: the team's people among `ids` whose "@Name" is in it, and @everyone. */
export async function discussionMentions(db: Db, body: string, ids: string[]): Promise<Mention[]> {
  const wanted = new Set(ids);
  const found = wanted.size ? mentionsIn(body, (await listDiscussionPeople(db)).filter((p) => wanted.has(p.id))) : [];
  return mentionsEveryone(body) ? [{ id: EVERYONE, name: EVERYONE }, ...found] : found;
}

/** How many of post `p` and its comments, by others, came after `since`. An `ignored` post counts only what tags the viewer. */
const freshCount = (db: Db, viewer: string, since: Fragment, ignored: Fragment) => {
  const tagsMe = db.json([{ id: viewer }] as never);
  return db`(
    (p.author_id is distinct from ${viewer}::uuid and p.created_at > ${since} and (not ${ignored} or p.mentions @> ${tagsMe}))::int
    + (select count(*)::int from public.discussion_comments c where c.post_id = p.id and c.author_id is distinct from ${viewer}::uuid
         and c.created_at > ${since} and (not ${ignored} or c.mentions @> ${tagsMe}))
  )`;
};

/**
 * For each post, as `r`: until when `viewer` has seen it (since they became an admin, at first),
 * whether they ignore it, and how many posts and comments by others are new to them.
 */
const readState = (db: Db, viewer: string) => db`
  cross join lateral (
    select coalesce(dr.ignored, false) as ignored,
           coalesce(dr.seen_at, (select granted_at from public.admin_permissions where profile_id = ${viewer} and permission = ${ADMIN_ROLE}), '-infinity') as since
    from (select 1) one left join public.discussion_reads dr on dr.profile_id = ${viewer} and dr.post_id = p.id
  ) seen
  cross join lateral (
    select seen.ignored, seen.since, ${freshCount(db, viewer, db`seen.since`, db`seen.ignored`)} as fresh
  ) r
`;

/** The tasks made from a post or comment, as JSON. A post's leave out its comments'. */
const tasksOf = (db: Db, from: "post" | "comment") => db`
  coalesce((
    select json_agg(json_build_object('id', t.id, 'title', t.title, 'done', t.completed_at is not null) order by t.opened_at)
    from public.admin_tasks t where ${from === "post" ? db`t.discussion_post_id = p.id and t.discussion_comment_id is null` : db`t.discussion_comment_id = c.id`}
  ), '[]')`;

/**
 * Posts, the most recently posted or commented on first, with their comments and what's new to the
 * viewer. `query` keeps those whose words, comments or author contain it; `before` pages on from a
 * post's activity; `postId` picks one.
 */
export async function listDiscussions(
  db: Db,
  viewer: string,
  options: { query?: string | null; before?: Date | null; postId?: string | null } = {},
): Promise<(Discussion & { activeAt: Date })[]> {
  const like = options.query?.trim() ? `%${options.query.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const before = options.before ?? null;
  type Raw = Omit<DiscussionComment, "createdAt" | "editedAt"> & { createdAt: string; editedAt: string | null };
  const rows = await db<(Omit<Discussion, "threads" | "commentCount"> & { activeAt: Date; comments: Raw[] })[]>`
    select p.id, p.author_id as "authorId", ${db.unsafe(name("a"))} as "authorName", a.avatar_key as "authorAvatarKey",
           p.body, p.body_doc as doc, p.mentions, p.image_key as "imageKey", p.created_at as "createdAt", p.edited_at as "editedAt",
           activity.at as "activeAt", r.since, r.fresh, r.ignored,
           ${reactionsTo(db, LIKES["discussion-post"], "p", viewer)} as reactions, ${tasksOf(db, "post")} as tasks,
           coalesce((
             select json_agg(json_build_object(
               'id', c.id, 'parentId', c.parent_id, 'authorId', c.author_id, 'authorName', ${db.unsafe(name("ca"))}, 'authorAvatarKey', ca.avatar_key,
               'body', c.body, 'doc', c.body_doc, 'mentions', c.mentions, 'imageKey', c.image_key, 'createdAt', c.created_at, 'editedAt', c.edited_at,
               'reactions', ${reactionsTo(db, LIKES["discussion-comment"], "c", viewer)}, 'tasks', ${tasksOf(db, "comment")}
             ) order by c.created_at)
             from public.discussion_comments c left join public.profiles ca on ca.id = c.author_id where c.post_id = p.id
           ), '[]') as comments
    from public.discussion_posts p
    left join public.profiles a on a.id = p.author_id
    cross join lateral (
      select greatest(p.created_at, max(c.created_at)) as at from public.discussion_comments c where c.post_id = p.id
    ) activity
    ${readState(db, viewer)}
    where (${before}::timestamptz is null or activity.at < ${before})
      and (${options.postId ?? null}::uuid is null or p.id = ${options.postId ?? null})
      and (${like}::text is null or p.body ilike ${like} or ${db.unsafe(name("a"))} ilike ${like}
           or exists (select 1 from public.discussion_comments c where c.post_id = p.id and c.body ilike ${like}))
    order by activity.at desc, p.id
    limit ${DISCUSSION_PAGE}
  `;
  return rows.map(({ comments, ...row }) => {
    const all = comments.map((c) => ({ ...c, createdAt: new Date(c.createdAt), editedAt: c.editedAt ? new Date(c.editedAt) : null }));
    const threads: DiscussionThread[] = all.filter((c) => !c.parentId).map((c) => ({ ...c, replies: all.filter((r) => r.parentId === c.id) }));
    return { ...row, commentCount: all.length, threads };
  });
}

/** How many posts and comments are new to someone, for the menu's badge. */
export async function countNewDiscussions(db: Db, viewer: string): Promise<number> {
  const [row] = await db<{ count: number }[]>`
    select coalesce(sum(r.fresh), 0)::int as count from public.discussion_posts p ${readState(db, viewer)}
  `;
  return row!.count;
}

/** What someone hasn't seen, one line a post, for their scheduled update: how much there is (`fresh`), and how much of it came after `since` (`recent`). */
export async function listNewDiscussions(db: Db, viewer: string, since: Date): Promise<{ author: string; body: string; fresh: number; recent: number }[]> {
  return db`
    select ${db.unsafe(name("a"))} as author, p.body, r.fresh, late.fresh as recent
    from public.discussion_posts p left join public.profiles a on a.id = p.author_id ${readState(db, viewer)}
    cross join lateral (select ${freshCount(db, viewer, db`greatest(r.since, ${since}::timestamptz)`, db`r.ignored`)} as fresh) late
    where r.fresh > 0 order by p.created_at desc
  `;
}

/** Changes whenever anything in the discussions does, so an open page knows to reload. */
export async function discussionsVersion(db: Db): Promise<string> {
  const [row] = await db<{ version: string }[]>`
    select concat_ws('.',
      (select concat_ws('-', count(*), extract(epoch from max(greatest(created_at, edited_at)))) from public.discussion_posts),
      (select concat_ws('-', count(*), extract(epoch from max(greatest(created_at, edited_at)))) from public.discussion_comments),
      -- Swapping one emoji for another keeps the reaction's row and its time.
      (select concat_ws('-', count(*), extract(epoch from max(created_at)), sum(hashtext(reaction))) from public.discussion_post_likes),
      (select concat_ws('-', count(*), extract(epoch from max(created_at)), sum(hashtext(reaction))) from public.discussion_comment_likes),
      (select concat_ws('-', count(*), count(completed_at)) from public.admin_tasks where discussion_post_id is not null)
    ) as version
  `;
  return row!.version;
}

/** Records that the viewer has seen posts up to `at`, when their page was loaded. Never moves back, nor past now. */
export async function markSeen(db: Db, viewer: string, postIds: string[], at: Date): Promise<void> {
  if (!postIds.length) return;
  await db`
    insert into public.discussion_reads as dr (profile_id, post_id, seen_at)
    select ${viewer}, id, least(${at}::timestamptz, clock_timestamp()) from public.discussion_posts where id = any (${postIds}::uuid[])
    on conflict (profile_id, post_id) do update set seen_at = greatest(dr.seen_at, excluded.seen_at)
  `;
}

/** Everything there is so far is seen. */
export async function markAllSeen(db: Db, viewer: string): Promise<void> {
  const rows = await db<{ id: string }[]>`select id from public.discussion_posts`;
  await markSeen(db, viewer, rows.map((r) => r.id), new Date());
}

/** Ignores a post for the viewer alone, or stops. Stopping starts afresh from now, not with what they skipped. */
export async function setIgnored(db: Db, viewer: string, postId: string, ignored: boolean): Promise<void> {
  await db`
    insert into public.discussion_reads (profile_id, post_id, ignored, seen_at)
    select ${viewer}, id, ${ignored}, clock_timestamp() from public.discussion_posts where id = ${postId}
    on conflict (profile_id, post_id) do update set ignored = excluded.ignored, seen_at = excluded.seen_at
  `;
}

/** Minutes an alert waits, so nobody is emailed about what they read in the meantime. */
const ALERT_WAIT = 5;

/**
 * Queues each team member's phone alerts and email about a post or comment, for the closest reason:
 * it tags them, it answers them, or it's anything at all. Phones hear of everything, and at once;
 * emails are only for what someone asked to hear. Someone ignoring the post hears only of a tag by name.
 */
async function tell(db: Db, args: { actor: string; postId: string; commentId: string | null; mentions: Mention[]; answered: string | null; edit?: boolean }) {
  const listening = (
    await db<{ id: string }[]>`
      select a.profile_id as id from public.admin_permissions a
      where ${organizes(db)} and not exists (
        select 1 from public.discussion_reads dr where dr.profile_id = a.profile_id and dr.post_id = ${args.postId} and dr.ignored
      )
    `
  ).map((r) => r.id);
  const everyone = args.mentions.some((m) => m.id === EVERYONE);
  const named = args.mentions.filter((m) => m.id !== EVERYONE).map((m) => m.id);
  const about = {
    event: args.commentId ?? args.postId, once: "discussion", actor: args.actor, waitMinutes: ALERT_WAIT,
    discussionPostId: args.postId, discussionCommentId: args.commentId ?? undefined,
  };
  const tagged = everyone ? [...new Set([...named, ...listening])] : named;
  const answered = !args.edit && args.answered && listening.includes(args.answered) ? args.answered : null;
  await queuePhoneAlerts(db, { actor: args.actor, postId: args.postId, commentId: args.commentId, tagged, answered, others: args.edit ? [] : listening });
  await queueAlert(db, "discussion_tagged", { ...about, to: tagged });
  // An edit tells only those it newly tags.
  if (args.edit) return;
  if (answered) await queueAlert(db, "discussion_reply", { ...about, to: [answered] });
  await queueAlert(db, "discussion_any", { ...about, to: listening });
}

const inTransaction = <T>(db: Db, work: (tx: Db) => Promise<T>) => db.begin((tx) => work(tx as unknown as Db)) as Promise<T>;

export async function createDiscussion(db: Db, authorId: string, c: Content): Promise<string> {
  return inTransaction(db, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into public.discussion_posts (author_id, body, body_doc, image_key, mentions)
      values (${authorId}, ${c.body}, ${docJson(tx, c.doc)}, ${c.imageKey}, ${tx.json(c.mentions)}) returning id
    `;
    await tell(tx, { actor: authorId, postId: row!.id, commentId: null, mentions: c.mentions, answered: null });
    return row!.id;
  });
}

/** Adds a comment, or with `parentId` a reply: one to a reply joins its thread. Null when the post or comment is gone. */
export async function addDiscussionComment(db: Db, authorId: string, args: Content & { postId: string; parentId: string | null }): Promise<string | null> {
  return inTransaction(db, async (tx) => {
    const [post] = await tx<{ authorId: string | null }[]>`select author_id as "authorId" from public.discussion_posts where id = ${args.postId}`;
    if (!post) return null;
    let parent: { id: string; authorId: string | null } | undefined;
    if (args.parentId) {
      [parent] = await tx<{ id: string; authorId: string | null }[]>`
        select coalesce(parent_id, id) as id, author_id as "authorId" from public.discussion_comments where id = ${args.parentId} and post_id = ${args.postId}
      `;
      if (!parent) return null;
    }
    const [row] = await tx<{ id: string }[]>`
      insert into public.discussion_comments (post_id, parent_id, author_id, body, body_doc, image_key, mentions)
      values (${args.postId}, ${parent?.id ?? null}, ${authorId}, ${args.body}, ${docJson(tx, args.doc)}, ${args.imageKey}, ${tx.json(args.mentions)}) returning id
    `;
    await tell(tx, { actor: authorId, postId: args.postId, commentId: row!.id, mentions: args.mentions, answered: parent ? parent.authorId : post.authorId });
    return row!.id;
  });
}

/** Changes the viewer's own post or comment. False when it isn't theirs. */
export async function editDiscussion(db: Db, viewer: string, kind: "post" | "comment", id: string, c: Content): Promise<boolean> {
  const table = db.unsafe(kind === "post" ? "public.discussion_posts" : "public.discussion_comments");
  return inTransaction(db, async (tx) => {
    const [was] = await tx<{ mentions: Mention[]; postId: string }[]>`
      select mentions, ${tx.unsafe(kind === "post" ? "id" : "post_id")} as "postId" from ${table} where id = ${id} and author_id = ${viewer} for update
    `;
    if (!was) return false;
    await tx`
      update ${table} set body = ${c.body}, body_doc = ${docJson(tx, c.doc)}, image_key = ${c.imageKey}, mentions = ${tx.json(c.mentions)}, edited_at = clock_timestamp()
      where id = ${id}
    `;
    const added = c.mentions.filter((m) => !was.mentions.some((w) => w.id === m.id));
    if (added.length) await tell(tx, { actor: viewer, postId: was.postId, commentId: kind === "comment" ? id : null, mentions: added, answered: null, edit: true });
    return true;
  });
}

/** Deletes the viewer's own post or comment, with everything under it. */
export async function deleteDiscussion(db: Db, viewer: string, kind: "post" | "comment", id: string): Promise<boolean> {
  const table = db.unsafe(kind === "post" ? "public.discussion_posts" : "public.discussion_comments");
  return (await db`delete from ${table} where id = ${id} and author_id = ${viewer} returning id`).length > 0;
}

/** Makes a task from a post or comment. Null when it's gone. Everyone who can open the task sees its name, so the writer chooses the words. */
export async function makeDiscussionTask(db: Db, viewer: string, kind: "post" | "comment", id: string, task: TaskInput): Promise<string | null> {
  const [source] = kind === "post"
    ? await db<{ postId: string }[]>`select id as "postId" from public.discussion_posts where id = ${id}`
    : await db<{ postId: string }[]>`select post_id as "postId" from public.discussion_comments where id = ${id}`;
  if (!source) return null;
  return inTransaction(db, async (tx) => {
    const taskId = await createTask(tx, viewer, task);
    await tx`update public.admin_tasks set discussion_post_id = ${source.postId}, discussion_comment_id = ${kind === "comment" ? id : null} where id = ${taskId}`;
    return taskId;
  });
}

/** The post a task was made in, if it's still there, for its page to link to. */
export async function getTaskDiscussion(db: Db, taskId: string): Promise<string | null> {
  const [row] = await db<{ postId: string | null }[]>`select discussion_post_id as "postId" from public.admin_tasks where id = ${taskId}`;
  return row?.postId ?? null;
}
