/**
 * The team inbox in the database (docs/feature-admin-console.md → The team inbox). Callers check
 * the viewer has the `admin` or `inbox` privilege; these functions trust the ids they're given.
 * Emails under the Admin subject are the exception: what reads a thread checks here that the
 * viewer holds the Admin role (`canSee`), and callers read a thread before changing it.
 */
import { queueAlert } from "./admin-alerts.server";
import { ADMIN_ROLE } from "./admin-roles";
import { subjectLabel, TEAM_EMAIL, type ContactMessage } from "./contact";
import type { Db } from "./db.server";
import { ADMIN_TOPIC, DELETED_DAYS, mergeRecipients, type ComposeInput, type InboundEmail, type InboxFolder, type MessageBody, type Recipient } from "./inbox";
import type { RichDoc } from "./rich-text";

export type InboxAdmin = { id: string; name: string };

/** A formatted message's document, as the jsonb value to store. */
const richJson = (db: Pick<Db, "json">, doc: RichDoc | null) => (doc ? db.json(doc as Parameters<Db["json"]>[0]) : null);

const personName = (alias: string, users: string) => `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${users}.email)`;

/**
 * Everyone who can open the inbox: Admins and holders of a role with the `inbox` privilege, except
 * deactivated accounts, which can do nothing until reactivated. For an email's `topic`, only those
 * who may see it.
 */
export async function listInboxAdmins(db: Db, topic?: string): Promise<InboxAdmin[]> {
  return db<InboxAdmin[]>`
    select distinct p.id, ${db.unsafe(personName("p", "u"))} as name
    from public.admin_permissions a
    join public.admin_roles r on r.key = a.permission
    join public.profiles p on p.id = a.profile_id
    left join auth.users u on u.id = p.id
    where (r.key = ${ADMIN_ROLE} or (${topic !== ADMIN_TOPIC} and 'inbox' = any (r.privileges))) and p.deactivated_at is null
    order by name
  `;
}

// --- Settings ---------------------------------------------------------------------------------

/** Each topic's watchers, by profile id. */
export async function getTopicWatchers(db: Db): Promise<Record<string, string[]>> {
  const rows = await db<{ topic: string; profileId: string }[]>`
    select topic, profile_id as "profileId" from public.inbox_topic_watchers
  `;
  const out: Record<string, string[]> = {};
  for (const row of rows) (out[row.topic] ??= []).push(row.profileId);
  return out;
}

export async function getMyTopics(db: Db, viewer: string): Promise<string[]> {
  const rows = await db<{ topic: string }[]>`select topic from public.inbox_topic_watchers where profile_id = ${viewer}`;
  return rows.map((r) => r.topic);
}

/** Replaces who watches what with `pairs`. */
export async function saveTopicWatchers(db: Db, pairs: { topic: string; profileId: string }[]): Promise<void> {
  await db`delete from public.inbox_topic_watchers`;
  if (pairs.length) {
    await db`insert into public.inbox_topic_watchers ${db(pairs.map((p) => ({ topic: p.topic, profile_id: p.profileId })))}`;
  }
  // A topic with one watcher is theirs: so are its threads nobody owns yet.
  await db`
    update public.inbox_threads t set assigned_to = w.profile_id, assigned_at = now(), read_at = null, read_by = null
    from (select topic, min(profile_id::text)::uuid as profile_id from public.inbox_topic_watchers group by topic having count(*) = 1) w
    where t.topic = w.topic and t.assigned_to is null and t.deleted_at is null
  `;
}

export async function getSignature(db: Db, viewer: string): Promise<string | null> {
  const [row] = await db<{ body: string }[]>`select body from public.inbox_signatures where profile_id = ${viewer}`;
  return row?.body ?? null;
}

export async function saveSignature(db: Db, viewer: string, body: string): Promise<void> {
  await db`
    insert into public.inbox_signatures (profile_id, body) values (${viewer}, ${body})
    on conflict (profile_id) do update set body = excluded.body, updated_at = now()
  `;
}

// --- Lists ------------------------------------------------------------------------------------

export type ThreadRow = {
  id: string;
  subject: string;
  topic: string;
  correspondentName: string | null;
  correspondentEmail: string;
  assignedTo: string | null;
  assignedName: string | null;
  readAt: Date | null;
  repliedAt: Date | null;
  starred: boolean;
  lastMessageAt: Date;
  deletedAt: Date | null;
  snippet: string;
  /** Who forwarded it to the viewer, when someone did and hasn't taken it back. */
  forwardedBy: string | null;
};

/** A person's id, or the column holding it in a query over people. */
type Viewer = string | ReturnType<Db>;

/** Whether the viewer may see thread `t` at all: one under Admin only as an admin, whoever owns it. */
function canSee(db: Db, viewer: Viewer) {
  return db`(t.topic <> ${ADMIN_TOPIC} or exists (
    select 1 from public.admin_permissions a where a.profile_id = ${viewer} and a.permission = ${ADMIN_ROLE}
  ))`;
}

/**
 * The viewer's default view, of the threads they can see. A thread nobody owns shows to everyone
 * watching its topic (to an admin watching none, every unowned thread). Once someone owns it, it
 * shows only to its owner, anyone who has replied in it, and admins it was forwarded to. Threads
 * under Admin show to every admin, owned or not.
 */
function myView(db: Db, viewer: Viewer) {
  return db`(
    t.topic = ${ADMIN_TOPIC}
    or (t.assigned_to is null and (
      not exists (select 1 from public.inbox_topic_watchers w where w.profile_id = ${viewer})
      or t.topic in (select w.topic from public.inbox_topic_watchers w where w.profile_id = ${viewer})
    ))
    or t.assigned_to = ${viewer}
    or exists (select 1 from public.inbox_messages m where m.thread_id = t.id and m.sent_by = ${viewer})
    or exists (select 1 from public.inbox_forwards f where f.thread_id = t.id and f.to_profile = ${viewer} and f.taken_back_at is null)
  )`;
}

/** Needs attention: not replied to, and nobody owns it or its owner hasn't opened its latest message. */
const NEEDS_ATTENTION = "t.replied_at is null and (t.assigned_to is null or t.read_at is null)";

/** Admin threads are in the Inbox from the start, so the other admins see one before anyone answers it. */
function inFolder(db: Db, folder: Exclude<InboxFolder, "drafts">, viewer: string) {
  switch (folder) {
    case "inbox":
      return db`t.deleted_at is null and (t.topic = ${ADMIN_TOPIC} or exists (select 1 from public.inbox_messages m where m.thread_id = t.id and m.direction = 'in'))`;
    case "starred":
      return db`t.deleted_at is null and exists (select 1 from public.inbox_stars s where s.thread_id = t.id and s.profile_id = ${viewer})`;
    case "sent":
      return db`t.deleted_at is null and exists (select 1 from public.inbox_messages m where m.thread_id = t.id and m.direction = 'out')`;
    case "deleted":
      return db`t.deleted_at is not null`;
  }
}

/** A folder's threads, newest first. The Inbox follows the viewer's default view unless `all`. */
export async function listThreads(
  db: Db,
  args: { viewer: string; folder: Exclude<InboxFolder, "drafts">; all: boolean; search?: string },
): Promise<ThreadRow[]> {
  const { viewer, folder, all } = args;
  const search = args.search?.trim() ?? "";
  const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db<ThreadRow[]>`
    select t.id, t.subject, t.topic, t.correspondent_name as "correspondentName", t.correspondent_email as "correspondentEmail",
           t.assigned_to as "assignedTo", ${db.unsafe(personName("ap", "au"))} as "assignedName",
           t.read_at as "readAt", t.replied_at as "repliedAt", t.last_message_at as "lastMessageAt", t.deleted_at as "deletedAt",
           exists (select 1 from public.inbox_stars s where s.thread_id = t.id and s.profile_id = ${viewer}) as starred,
           coalesce(last.body, '') as snippet,
           (select ${db.unsafe(personName("fp", "fu"))} from public.inbox_forwards f
              left join public.profiles fp on fp.id = f.forwarded_by left join auth.users fu on fu.id = fp.id
              where f.thread_id = t.id and f.to_profile = ${viewer} and f.taken_back_at is null
              order by f.created_at desc limit 1) as "forwardedBy"
    from public.inbox_threads t
    left join public.profiles ap on ap.id = t.assigned_to
    left join auth.users au on au.id = ap.id
    left join lateral (
      select left(m.body, 400) as body from public.inbox_messages m where m.thread_id = t.id order by m.created_at desc limit 1
    ) last on true
    where ${inFolder(db, folder, viewer)} and ${canSee(db, viewer)}
      and ${folder === "inbox" && !all ? myView(db, viewer) : db`true`}
      and ${search ? db`(t.subject ilike ${like} or t.correspondent_name ilike ${like} or t.correspondent_email ilike ${like}
              or exists (select 1 from public.inbox_messages m where m.thread_id = t.id and m.body ilike ${like}))` : db`true`}
    order by ${folder === "deleted" ? db`t.deleted_at desc` : db`t.last_message_at desc`}
    limit 500
  `;
}

/** How many contact form letters the viewer can see in the inbox, deleted ones aside. */
export async function countContactLetters(db: Db, viewer: string): Promise<number> {
  const [row] = await db<{ count: number }[]>`
    select count(*)::int as count from public.inbox_threads t
    where t.subject like 'Contact Form: %' and ${inFolder(db, "inbox", viewer)} and ${canSee(db, viewer)}
  `;
  return row!.count;
}

/** The threads that reached the viewer after `since`: a message came, or it was assigned or forwarded to them. */
export async function listNewThreadIds(db: Db, viewer: string, since: Date): Promise<Set<string>> {
  const rows = await db<{ id: string }[]>`
    select t.id from public.inbox_threads t
    where ${canSee(db, viewer)} and (
      t.last_message_at > ${since} or (t.assigned_to = ${viewer} and t.assigned_at > ${since})
      or exists (select 1 from public.inbox_forwards f where f.thread_id = t.id and f.to_profile = ${viewer} and f.taken_back_at is null and f.created_at > ${since})
    )
  `;
  return new Set(rows.map((r) => r.id));
}

/** Threads needing attention in the viewer's default view, for the menus. */
export async function countUnread(db: Db, viewer: string): Promise<number> {
  const [row] = await db<{ count: number }[]>`
    select count(*)::int as count from public.inbox_threads t
    where ${db.unsafe(NEEDS_ATTENTION)} and ${inFolder(db, "inbox", viewer)} and ${canSee(db, viewer)} and ${myView(db, viewer)}
  `;
  return row!.count;
}

export async function countDrafts(db: Db, viewer: string): Promise<number> {
  const [row] = await db<{ count: number }[]>`
    select count(*)::int as count from public.inbox_drafts d left join public.inbox_threads t on t.id = d.thread_id
    where d.profile_id = ${viewer} and (t.id is null or ${canSee(db, viewer)})
  `;
  return row!.count;
}

// --- One thread -------------------------------------------------------------------------------

export type ThreadDetail = Omit<ThreadRow, "snippet" | "forwardedBy"> & {
  replyToken: string;
  /** The group it went to, when it went to one. Replies go to its people, unless it's been deleted. */
  group: { id: string; name: string; deleted: boolean } | null;
  readByName: string | null;
  repliedByName: string | null;
};

export type InboxMessage = {
  id: string;
  direction: "in" | "out";
  fromName: string | null;
  fromEmail: string;
  toEmail: string;
  body: string;
  /** The formatting of a message written in the app; null for email that arrived. */
  bodyRich: RichDoc | null;
  sentByName: string | null;
  createdAt: Date;
};

export type ForwardEntry = {
  id: string;
  forwardedBy: string | null;
  forwardedByName: string | null;
  toProfile: string | null;
  toName: string | null;
  toEmail: string | null;
  note: string;
  createdAt: Date;
  seenAt: Date | null;
  takenBackAt: Date | null;
};

/** A thread the viewer can see; null otherwise, as for one that doesn't exist. */
export async function getThread(db: Db, threadId: string, viewer: string): Promise<ThreadDetail | null> {
  const [row] = await db<ThreadDetail[]>`
    select t.id, t.subject, t.topic, t.correspondent_name as "correspondentName", t.correspondent_email as "correspondentEmail",
           t.assigned_to as "assignedTo", ${db.unsafe(personName("ap", "au"))} as "assignedName",
           t.read_at as "readAt", t.replied_at as "repliedAt", t.last_message_at as "lastMessageAt", t.deleted_at as "deletedAt",
           t.reply_token as "replyToken",
           case when g.id is not null then json_build_object('id', g.id, 'name', g.name, 'deleted', g.deleted_at is not null) end as "group",
           ${db.unsafe(personName("rp", "ru"))} as "readByName", ${db.unsafe(personName("pp", "pu"))} as "repliedByName",
           exists (select 1 from public.inbox_stars s where s.thread_id = t.id and s.profile_id = ${viewer}) as starred
    from public.inbox_threads t
    left join public.profiles ap on ap.id = t.assigned_to left join auth.users au on au.id = ap.id
    left join public.profiles rp on rp.id = t.read_by left join auth.users ru on ru.id = rp.id
    left join public.profiles pp on pp.id = t.replied_by left join auth.users pu on pu.id = pp.id
    left join public.inbox_groups g on g.id = t.group_id
    where t.id = ${threadId} and ${canSee(db, viewer)}
  `;
  return row ?? null;
}

/** Whether the viewer can see a thread, for actions that don't need to read it. */
export async function canSeeThread(db: Db, threadId: string, viewer: string): Promise<boolean> {
  const rows = await db`select 1 from public.inbox_threads t where t.id = ${threadId} and ${canSee(db, viewer)}`;
  return rows.length > 0;
}

export async function listMessages(db: Db, threadId: string): Promise<InboxMessage[]> {
  return db<InboxMessage[]>`
    select m.id, m.direction, m.from_name as "fromName", m.from_email as "fromEmail", m.to_email as "toEmail", m.body, m.body_rich as "bodyRich",
           ${db.unsafe(personName("sp", "su"))} as "sentByName", m.created_at as "createdAt"
    from public.inbox_messages m
    left join public.profiles sp on sp.id = m.sent_by left join auth.users su on su.id = sp.id
    where m.thread_id = ${threadId}
    order by m.created_at, m.id
  `;
}

export async function listForwards(db: Db, threadId: string): Promise<ForwardEntry[]> {
  return db<ForwardEntry[]>`
    select f.id, f.forwarded_by as "forwardedBy", ${db.unsafe(personName("bp", "bu"))} as "forwardedByName",
           f.to_profile as "toProfile", ${db.unsafe(personName("tp", "tu"))} as "toName", f.to_email as "toEmail",
           f.note, f.created_at as "createdAt", f.seen_at as "seenAt", f.taken_back_at as "takenBackAt"
    from public.inbox_forwards f
    left join public.profiles bp on bp.id = f.forwarded_by left join auth.users bu on bu.id = bp.id
    left join public.profiles tp on tp.id = f.to_profile left join auth.users tu on tu.id = tp.id
    where f.thread_id = ${threadId}
    order by f.created_at desc
  `;
}

/**
 * What opening a thread does: it's read once its owner opens it, and forwards to the viewer count
 * as seen, so they can no longer be taken back. Opening never takes ownership. A thread the viewer
 * can't see stays as it is. Answers whether anything changed.
 */
export async function openThread(db: Db, threadId: string, viewer: string): Promise<boolean> {
  if (!(await canSeeThread(db, threadId, viewer))) return false;
  const read = await db`
    update public.inbox_threads set read_at = now(), read_by = ${viewer}
    where id = ${threadId} and assigned_to = ${viewer} and read_at is null
    returning id
  `;
  const seen = await db`
    update public.inbox_forwards set seen_at = now()
    where thread_id = ${threadId} and to_profile = ${viewer} and seen_at is null and taken_back_at is null
    returning id
  `;
  return read.length + seen.length > 0;
}

export async function markUnread(db: Db, threadId: string): Promise<void> {
  await db`update public.inbox_threads set read_at = null, read_by = null, replied_at = null, replied_by = null where id = ${threadId}`;
}

/** Mark as read: only the owner's counts. */
export async function markRead(db: Db, threadId: string, viewer: string): Promise<void> {
  await db`update public.inbox_threads set read_at = coalesce(read_at, now()), read_by = coalesce(read_by, ${viewer}) where id = ${threadId} and assigned_to = ${viewer}`;
}

/**
 * Makes the viewer the owner of a thread nobody owns, as Assign to me, replying, saving a reply
 * draft or ticking Replied do. Nobody can take a thread someone owns; only Reassign hands it on.
 * Answers whether the viewer took it.
 */
export async function claimThread(db: Db, threadId: string, viewer: string): Promise<boolean> {
  const rows = await db`
    update public.inbox_threads set assigned_to = ${viewer}, assigned_at = now(), read_at = now(), read_by = ${viewer}
    where id = ${threadId} and assigned_to is null
    returning id
  `;
  return rows.length > 0;
}

/** Ticking Replied, for one answered outside the app; unticking makes it read again. */
export async function setReplied(db: Db, threadId: string, viewer: string, replied: boolean): Promise<void> {
  if (replied) {
    await claimThread(db, threadId, viewer);
    await db`
      update public.inbox_threads set replied_at = now(), replied_by = ${viewer},
        read_at = coalesce(read_at, now()), read_by = coalesce(read_by, ${viewer})
      where id = ${threadId}
    `;
  } else {
    await db`update public.inbox_threads set replied_at = null, replied_by = null where id = ${threadId}`;
  }
}

export async function setStar(db: Db, threadId: string, viewer: string, starred: boolean): Promise<void> {
  if (starred) await db`insert into public.inbox_stars (thread_id, profile_id) values (${threadId}, ${viewer}) on conflict do nothing`;
  else await db`delete from public.inbox_stars where thread_id = ${threadId} and profile_id = ${viewer}`;
}

/**
 * Hands a thread to another admin, who sees it as needing attention until they open it. Only its
 * owner can, or anyone while nobody owns it. Answers whether it moved.
 */
export async function reassign(db: Db, threadId: string, to: string, viewer: string): Promise<boolean> {
  const rows = await db`
    update public.inbox_threads set assigned_to = ${to}, assigned_at = now(), read_at = null, read_by = null
    where id = ${threadId} and (assigned_to is null or assigned_to = ${viewer})
    returning id
  `;
  if (rows.length) await queueAlert(db, "inbox_handed", { event: `${threadId}:${crypto.randomUUID()}`, actor: viewer, to: [to], threadId });
  return rows.length > 0;
}

/** Tells the people whose inbox shows a thread that a message came in. */
async function tellNewMessage(db: Db, threadId: string, messageId: string): Promise<void> {
  const people = await db<{ id: string }[]>`
    select p.id from public.profiles p join public.admin_email_settings s on s.profile_id = p.id, public.inbox_threads t
    where t.id = ${threadId} and ${canSee(db, db`p.id`)} and ${myView(db, db`p.id`)}
  `;
  await queueAlert(db, "inbox_new", { event: messageId, actor: null, to: people.map((p) => p.id), threadId });
}

/**
 * The one admin watching `topic`, as SQL: they own its new threads. Null when several or none do.
 * A watcher who can no longer open the inbox doesn't count, so no email goes where nobody reads it.
 */
function soleWatcher(db: Db, topic: string) {
  return db`(
    select min(w.profile_id::text)::uuid from public.inbox_topic_watchers w join public.profiles p on p.id = w.profile_id
    where w.topic = ${topic} and p.deactivated_at is null and exists (
      select 1 from public.admin_permissions a join public.admin_roles r on r.key = a.permission
      where a.profile_id = p.id and (r.key = ${ADMIN_ROLE} or 'inbox' = any (r.privileges))
    )
    having count(*) = 1
  )`;
}

export async function deleteThread(db: Db, threadId: string, viewer: string): Promise<void> {
  await db`update public.inbox_threads set deleted_at = now(), deleted_by = ${viewer} where id = ${threadId} and deleted_at is null`;
}

export async function restoreThread(db: Db, threadId: string): Promise<void> {
  await db`update public.inbox_threads set deleted_at = null, deleted_by = null where id = ${threadId}`;
}

/**
 * Erases the threads in Deleted that the viewer can see, with their messages. `upTo` is when the
 * newest one they were shown was deleted, so one a teammate deletes meanwhile stays. It's compared
 * in milliseconds, all a Date holds of Postgres's microseconds.
 */
export async function emptyDeleted(db: Db, viewer: string, upTo: Date): Promise<number> {
  const rows = await db`
    delete from public.inbox_threads t
    where date_trunc('milliseconds', t.deleted_at) <= ${upTo} and ${canSee(db, viewer)}
    returning t.id
  `;
  return rows.length;
}

/** Erases threads deleted more than 30 days ago, with their messages. Runs every minute from the cron. */
export async function purgeDeletedThreads(db: Db): Promise<number> {
  const rows = await db`
    delete from public.inbox_threads where deleted_at < now() - make_interval(days => ${DELETED_DAYS}) returning id
  `;
  return rows.length;
}

// --- Mail in and out --------------------------------------------------------------------------

/** A contact form message, as a new thread on its subject's topic, owned by its one watcher if it has one. */
export async function createContactThread(db: Db, message: ContactMessage, signedInAs: string | null): Promise<{ id: string; replyToken: string }> {
  const body = signedInAs && signedInAs !== message.email ? `${message.message}\n\n[Sent while signed in as ${signedInAs}.]` : message.message;
  const [thread] = await db<{ id: string; replyToken: string }[]>`
    insert into public.inbox_threads (topic, subject, correspondent_name, correspondent_email, assigned_to, assigned_at)
    select ${message.subject}, ${`Contact Form: ${subjectLabel(message.subject)}`}, ${message.name}, ${message.email}, o.owner,
           case when o.owner is not null then now() end
    from (select ${soleWatcher(db, message.subject)} as owner) o
    returning id, reply_token as "replyToken"
  `;
  const [first] = await db<{ id: string }[]>`
    insert into public.inbox_messages (thread_id, direction, from_name, from_email, to_email, body)
    values (${thread!.id}, 'in', ${message.name}, ${message.email}, ${TEAM_EMAIL}, ${body})
    returning id
  `;
  await tellNewMessage(db, thread!.id, first!.id);
  return thread!;
}

/**
 * Files an email that reached Postmark's inbound address: into the thread its token names, else as
 * a new thread on 'other'. One from team@ is a reply someone sent from Gmail, so it counts as the
 * team's answer. A message Postmark already delivered changes nothing.
 */
export async function receiveInbound(db: Db, email: InboundEmail): Promise<{ threadId: string; added: boolean }> {
  if (email.messageId) {
    const [seen] = await db<{ threadId: string }[]>`select thread_id as "threadId" from public.inbox_messages where postmark_id = ${email.messageId}`;
    if (seen) return { threadId: seen.threadId, added: false };
  }
  const [existing] = email.token
    ? await db<{ id: string; correspondentEmail: string }[]>`
        select id, correspondent_email as "correspondentEmail" from public.inbox_threads where reply_token = ${email.token}`
    : [];
  let threadId = existing?.id;
  if (!threadId) {
    const [created] = await db<{ id: string }[]>`
      insert into public.inbox_threads (topic, subject, correspondent_name, correspondent_email, assigned_to, assigned_at)
      select 'other', ${email.subject}, ${email.fromName}, ${email.fromEmail}, o.owner, case when o.owner is not null then now() end
      from (select ${soleWatcher(db, "other")} as owner) o
      returning id
    `;
    threadId = created!.id;
  }
  const direction = email.fromTeam ? "out" : "in";
  const toEmail = email.fromTeam ? (existing?.correspondentEmail ?? TEAM_EMAIL) : TEAM_EMAIL;
  const [message] = await db<{ id: string }[]>`
    insert into public.inbox_messages (thread_id, direction, from_name, from_email, to_email, body, postmark_id)
    values (${threadId}, ${direction}, ${email.fromName}, ${email.fromEmail}, ${toEmail}, ${email.body}, ${email.messageId})
    returning id
  `;
  if (email.fromTeam) {
    await db`update public.inbox_threads set last_message_at = clock_timestamp(), replied_at = now(), replied_by = null where id = ${threadId}`;
  } else {
    // A new message needs attention again, and brings a deleted thread back.
    await db`
      update public.inbox_threads set last_message_at = clock_timestamp(), read_at = null, read_by = null, replied_at = null, replied_by = null,
        deleted_at = null, deleted_by = null
      where id = ${threadId}
    `;
    await tellNewMessage(db, threadId, message!.id);
  }
  return { threadId, added: true };
}

/**
 * Records a reply the viewer sent: the thread is replied, it becomes theirs if nobody owned it,
 * and their reply draft goes. Replying to someone else's thread keeps it theirs.
 */
export async function recordReply(db: Db, threadId: string, viewer: string, m: { toEmail: string } & MessageBody): Promise<void> {
  await claimThread(db, threadId, viewer);
  await db`
    insert into public.inbox_messages (thread_id, direction, from_name, from_email, to_email, body, body_rich, sent_by)
    values (${threadId}, 'out', 'Limicon', ${TEAM_EMAIL}, ${m.toEmail}, ${m.body}, ${richJson(db, m.bodyRich ?? null)}, ${viewer})
  `;
  await db`
    update public.inbox_threads set last_message_at = clock_timestamp(), replied_at = now(), replied_by = ${viewer}
    where id = ${threadId}
  `;
  await deleteReplyDraft(db, threadId, viewer);
}

/**
 * A new email the viewer wrote, as a thread assigned to them. One to a `group` is a conversation
 * with the group: it carries the group's name, and team@ where an address goes. Returns its id and
 * reply token.
 */
export async function createComposedThread(db: Db, viewer: string, input: ComposeInput, group: { id: string; name: string } | null = null): Promise<{ id: string; replyToken: string }> {
  const [thread] = await db<{ id: string; replyToken: string }[]>`
    insert into public.inbox_threads (topic, subject, correspondent_name, correspondent_email, group_id, assigned_to, assigned_at, read_at, read_by, replied_at, replied_by)
    values (${input.topic}, ${input.subject}, ${group?.name ?? null}, ${group ? TEAM_EMAIL : input.to}, ${group?.id ?? null}, ${viewer}, now(), now(), ${viewer}, now(), ${viewer})
    returning id, reply_token as "replyToken"
  `;
  await db`
    insert into public.inbox_messages (thread_id, direction, from_name, from_email, to_email, body, body_rich, sent_by)
    values (${thread!.id}, 'out', 'Limicon', ${TEAM_EMAIL}, ${input.to}, ${input.body}, ${richJson(db, input.bodyRich)}, ${viewer})
  `;
  return thread!;
}

// --- Drafts -----------------------------------------------------------------------------------

export type Draft = { id: string; threadId: string | null; to: string; subject: string; topic: string; body: string; bodyRich: RichDoc | null; updatedAt: Date };

const draftColumns = (db: Db) =>
  db`d.id, d.thread_id as "threadId", d.to_email as "to", d.subject, d.topic, d.body, d.body_rich as "bodyRich", d.updated_at as "updatedAt"`;

/** The viewer's drafts, newest first; a reply's subject is its thread's. Replies to threads they can't see stay out. */
export async function listDrafts(db: Db, viewer: string): Promise<(Draft & { threadSubject: string | null; threadTo: string | null })[]> {
  return db`
    select ${draftColumns(db)}, t.subject as "threadSubject", t.correspondent_email as "threadTo"
    from public.inbox_drafts d left join public.inbox_threads t on t.id = d.thread_id
    where d.profile_id = ${viewer} and (t.id is null or ${canSee(db, viewer)})
    order by d.updated_at desc
  `;
}

export async function getDraft(db: Db, draftId: string, viewer: string): Promise<Draft | null> {
  const [row] = await db<Draft[]>`select ${draftColumns(db)} from public.inbox_drafts d where d.id = ${draftId} and d.profile_id = ${viewer}`;
  return row ?? null;
}

export async function getReplyDraft(db: Db, threadId: string, viewer: string): Promise<Draft | null> {
  const [row] = await db<Draft[]>`select ${draftColumns(db)} from public.inbox_drafts d where d.thread_id = ${threadId} and d.profile_id = ${viewer}`;
  return row ?? null;
}

/** Saves the viewer's reply draft; starting a reply takes a thread nobody owns. */
export async function saveReplyDraft(db: Db, threadId: string, viewer: string, m: MessageBody): Promise<void> {
  await claimThread(db, threadId, viewer);
  await db`
    insert into public.inbox_drafts (profile_id, thread_id, body, body_rich) values (${viewer}, ${threadId}, ${m.body}, ${richJson(db, m.bodyRich)})
    on conflict (profile_id, thread_id) where thread_id is not null do update set body = excluded.body, body_rich = excluded.body_rich, updated_at = now()
  `;
}

/** Saves a new email's draft, as a new one or over `draftId`; answers its id. */
export async function saveComposeDraft(db: Db, viewer: string, draftId: string | null, input: ComposeInput): Promise<string> {
  if (draftId) {
    const [row] = await db<{ id: string }[]>`
      update public.inbox_drafts set to_email = ${input.to}, subject = ${input.subject}, topic = ${input.topic}, body = ${input.body}, body_rich = ${richJson(db, input.bodyRich)}, updated_at = now()
      where id = ${draftId} and profile_id = ${viewer} and thread_id is null
      returning id
    `;
    if (row) return row.id;
  }
  const [row] = await db<{ id: string }[]>`
    insert into public.inbox_drafts (profile_id, to_email, subject, topic, body, body_rich)
    values (${viewer}, ${input.to}, ${input.subject}, ${input.topic}, ${input.body}, ${richJson(db, input.bodyRich)})
    returning id
  `;
  return row!.id;
}

export async function deleteReplyDraft(db: Db, threadId: string, viewer: string): Promise<void> {
  await db`delete from public.inbox_drafts where thread_id = ${threadId} and profile_id = ${viewer}`;
}

export async function deleteDraft(db: Db, draftId: string, viewer: string): Promise<void> {
  await db`delete from public.inbox_drafts where id = ${draftId} and profile_id = ${viewer}`;
}

// --- Forwarding -------------------------------------------------------------------------------

/** Forwards a thread to another admin, or logs one emailed to an address. */
export async function recordForward(
  db: Db,
  threadId: string,
  viewer: string,
  to: { profileId: string } | { email: string },
  note: string,
): Promise<void> {
  const toProfile = "profileId" in to ? to.profileId : null;
  const toEmail = "email" in to ? to.email : null;
  // An address gets the email at once, so there's nothing to take back.
  await db`
    insert into public.inbox_forwards (thread_id, forwarded_by, to_profile, to_email, note, seen_at)
    values (${threadId}, ${viewer}, ${toProfile}, ${toEmail}, ${note}, ${toEmail ? db`now()` : null})
  `;
  if (toProfile) await queueAlert(db, "inbox_handed", { event: `${threadId}:${crypto.randomUUID()}`, actor: viewer, to: [toProfile], threadId });
}

/** Takes back a forward to an admin who hasn't opened it yet. Only its sender can. */
export async function takeBackForward(db: Db, forwardId: string, viewer: string): Promise<"taken-back" | "seen" | "not-found"> {
  const [row] = await db<{ id: string }[]>`
    update public.inbox_forwards set taken_back_at = now()
    where id = ${forwardId} and forwarded_by = ${viewer} and to_profile is not null and seen_at is null and taken_back_at is null
    returning id
  `;
  if (row) return "taken-back";
  const [exists] = await db`select 1 from public.inbox_forwards where id = ${forwardId} and forwarded_by = ${viewer}`;
  return exists ? "seen" : "not-found";
}

// --- Recipients -------------------------------------------------------------------------------

/**
 * Who a new email or forward could go to, for the To box's suggestions: members with an active
 * account, then the mailing list, whose name or address contains `q`. Those starting with it come
 * first. Only inbox users reach this, and it shows what the Users and Mailing list pages show them.
 */
export async function searchRecipients(db: Db, q: string, limit = 8): Promise<Recipient[]> {
  const term = q.trim().slice(0, 100);
  if (!term) return [];
  const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const prefix = `${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const members = await db<{ name: string | null; email: string }[]>`
    select nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, lower(u.email) as email
    from public.profiles p join auth.users u on u.id = p.id
    where p.deactivated_at is null and u.email is not null
      and (u.email ilike ${pattern} or concat_ws(' ', p.first_name, p.last_name) ilike ${pattern})
    order by (u.email ilike ${prefix} or p.first_name ilike ${prefix} or p.last_name ilike ${prefix}) desc,
             concat_ws(' ', p.first_name, p.last_name), u.email
    limit ${limit}
  `;
  const contacts = await db<{ name: string | null; email: string }[]>`
    select c.name, c.email from public.contacts c
    where c.email ilike ${pattern} or c.name ilike ${pattern}
    order by (c.email ilike ${prefix} or c.name ilike ${prefix}) desc, c.name nulls last, c.email
    limit ${limit}
  `;
  return mergeRecipients(term, members, contacts, limit);
}
