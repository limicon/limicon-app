/**
 * Data access for private chats, between two members or in a group (docs/feature-community.md →
 * Chats). Every function takes the signed-in member's id and reaches only chats they're in.
 * Nobody else may read a chat, admins included (PRD MSG-5), so nothing else queries these tables.
 */
import { docJson, holdsAdminRole, reactionsTo, type Reactor } from "~/lib/community.server";
import { CHAT_PAGE, GROUP_MAX } from "~/lib/chats";
import type { Db } from "~/lib/db.server";
import { isCurrentMember } from "~/lib/profiles.server";
import type { Reactions } from "~/lib/reactions";
import type { RichDoc } from "~/lib/rich-text";

const fullName = (alias: string) => `nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

export type ChatPerson = { id: string; name: string; avatarKey: string | null };

/** Someone found by name, with whether they hold the Admin role. */
export type FoundPerson = ChatPerson & { isAdmin: boolean };

type LastMessage = {
  lastBody: string;
  /** The last message has a picture. */
  lastImage: boolean;
  /** It's something someone did to the group, so their name goes before it. */
  lastIsEvent: boolean;
  lastIsMine: boolean;
  lastSender: string;
  lastAt: Date;
  unread: number;
};

/** A chat with one `person`, or a `group`. */
export type ChatSummary = LastMessage &
  ({ person: ChatPerson; group: null } | { person: null; group: { id: string; name: string; people: number } });

/**
 * The member's side of each of their chats. `key` is the id its page goes by: the other person's,
 * or a group's own (null when the other person's account is gone). They see only messages after
 * `from_id`, and `read_id` is the last they've read.
 */
const myChats = (sql: Db, userId: string) => sql`
  select id, case when member_a = ${userId} then member_b else member_a end as key, null::text as name,
         case when member_a = ${userId} then a_read_id else b_read_id end as read_id, 0::bigint as from_id
  from public.chats
  where member_a = ${userId} or member_b = ${userId}
  union all
  select c.id, c.id, c.name, g.read_id, g.joined_after_id
  from public.chat_group_members g join public.chats c on c.id = g.chat_id
  where g.profile_id = ${userId}
`;

/** The member's chats, the one with the latest message first. */
export async function listChats(sql: Db, userId: string): Promise<ChatSummary[]> {
  return sql<ChatSummary[]>`
    select case when c.name is null then json_build_object('id', p.id, 'name', coalesce(${sql.unsafe(fullName("p"))}, 'A member'), 'avatarKey', p.avatar_key) end as person,
           case when c.name is not null then json_build_object(
             'id', c.id, 'name', c.name, 'people', (select count(*) from public.chat_group_members g where g.chat_id = c.id)
           ) end as group,
           left(last.body, 140) as "lastBody", last.image_key is not null as "lastImage", last.event as "lastIsEvent",
           coalesce(last.sender_id = ${userId}, false) as "lastIsMine", coalesce(${sql.unsafe(fullName("s"))}, 'A member') as "lastSender",
           last.created_at as "lastAt",
           (select count(*) from public.chat_messages m
            where m.chat_id = c.id and m.id > greatest(c.read_id, c.from_id) and m.sender_id is distinct from ${userId})::int as unread
    from (${myChats(sql, userId)}) c
    left join public.profiles p on p.id = c.key and c.name is null
    cross join lateral (
      select * from public.chat_messages m where m.chat_id = c.id and m.id > c.from_id order by m.id desc limit 1
    ) last
    left join public.profiles s on s.id = last.sender_id
    where c.name is not null or p.id is not null
    order by last.id desc
  `;
}

/**
 * How many messages the member hasn't read, for the number on the chat icon. `except` leaves out
 * the chat with that key, which the page being opened marks read.
 */
export async function countUnreadMessages(sql: Db, userId: string, except: string | null = null): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count
    from (${myChats(sql, userId)}) c
    join public.chat_messages m on m.chat_id = c.id and m.id > greatest(c.read_id, c.from_id)
    where c.key is not null and m.sender_id is distinct from ${userId}
      and (${except}::uuid is null or c.key <> ${except}::uuid)
  `;
  return row!.count;
}

export type ChatMessage = {
  id: number;
  mine: boolean;
  /** Who sent it. The id is null once their account is gone. */
  sender: { id: string | null; name: string; avatarKey: string | null };
  body: string;
  doc: RichDoc | null;
  /** A picture or GIF, which may be all there is. */
  imageKey: string | null;
  /** True for what the sender did to a group, such as "added Grace": their name goes before it. */
  event: boolean;
  reactions: Reactions;
  createdAt: Date;
};

const REACTIONS = { table: "public.chat_message_reactions", key: "message_id" };

type Messages = {
  /** Oldest first. */
  messages: ChatMessage[];
  /** There are messages before these. */
  more: boolean;
};

/** A page of the messages after `from` in a chat. Callers have checked the member is in it. */
async function listMessages(sql: Db, userId: string, chatId: string, from: number, before: number | null): Promise<Messages> {
  const rows = await sql<ChatMessage[]>`
    select m.id::int as id, coalesce(m.sender_id = ${userId}, false) as mine, m.body, m.body_doc as doc, m.image_key as "imageKey",
           json_build_object('id', s.id, 'name', coalesce(${sql.unsafe(fullName("s"))}, 'A member'), 'avatarKey', s.avatar_key) as sender,
           m.event, ${reactionsTo(sql, REACTIONS, "m", userId)} as reactions, m.created_at as "createdAt"
    from public.chat_messages m left join public.profiles s on s.id = m.sender_id
    where m.chat_id = ${chatId} and m.id > ${from} and (${before}::bigint is null or m.id < ${before}::bigint)
    order by m.id desc
    limit ${CHAT_PAGE + 1}
  `;
  return { messages: rows.slice(0, CHAT_PAGE).reverse(), more: rows.length > CHAT_PAGE };
}

export type Chat = Messages & {
  person: ChatPerson;
  /** Why the member can't write here now, if they can't. */
  blocked: "mine" | "theirs" | null;
};

/**
 * Whether these two may message each other now: both allow private messages, so whoever is
 * written to can answer, and the other is a current member. The Members area checks the writer is.
 */
async function getPair(sql: Db, userId: string, otherId: string) {
  const [row] = await sql<(ChatPerson & { current: boolean; mineAllow: boolean; theyAllow: boolean; chatId: string | null })[]>`
    select p.id, coalesce(${sql.unsafe(fullName("p"))}, 'A member') as name, p.avatar_key as "avatarKey",
           (${sql.unsafe(isCurrentMember("p"))}) as current, me.allow_messages as "mineAllow", p.allow_messages as "theyAllow",
           (select id from public.chats where member_a = least(p.id, me.id) and member_b = greatest(p.id, me.id)) as "chatId"
    from public.profiles p join public.profiles me on me.id = ${userId}
    where p.id = ${otherId} and p.id <> me.id
  `;
  // Someone who isn't a current member shows only to people who already have a chat with them.
  if (!row || (!row.current && !row.chatId)) return null;
  const { current, mineAllow, theyAllow, chatId, ...person } = row;
  const blocked: Chat["blocked"] = !current || !theyAllow ? "theirs" : !mineAllow ? "mine" : null;
  return { person, chatId, blocked };
}

/** The member's chat with someone, maybe with no messages yet; `before` pages back. Null when there's no such member. */
export async function getChat(sql: Db, userId: string, otherId: string, before: number | null = null): Promise<Chat | null> {
  const pair = await getPair(sql, userId, otherId);
  if (!pair) return null;
  const page = pair.chatId ? await listMessages(sql, userId, pair.chatId, 0, before) : { messages: [], more: false };
  return { person: pair.person, blocked: pair.blocked, ...page };
}

/**
 * Changes whenever the member's chat with this key gets a message or its reactions change, so an
 * open chat knows to reload. A page reads it before its messages: a change in between then means
 * one extra reload, never a missed change. "0-0" for a chat they aren't in.
 */
export async function chatVersion(sql: Db, userId: string, key: string): Promise<string> {
  const [row] = await sql<{ version: string }[]>`
    select concat(
             coalesce((select max(m.id) from public.chat_messages m where m.chat_id = c.id and m.id > c.from_id), 0),
             '-', chat.reaction_changes
           ) as version
    from (${myChats(sql, userId)}) c join public.chats chat on chat.id = c.id
    where c.key = ${key}
  `;
  return row?.version ?? "0-0";
}

/** Marks the member's chat with this key read, up to the last message they were shown. */
export async function markChatRead(sql: Db, userId: string, key: string, upTo: number): Promise<void> {
  await sql`
    update public.chats
    set a_read_id = case when member_a = ${userId} then greatest(a_read_id, ${upTo}::bigint) else a_read_id end,
        b_read_id = case when member_b = ${userId} then greatest(b_read_id, ${upTo}::bigint) else b_read_id end
    where member_a = least(${userId}::uuid, ${key}::uuid) and member_b = greatest(${userId}::uuid, ${key}::uuid)
  `;
  await sql`
    update public.chat_group_members set read_id = greatest(read_id, ${upTo}::bigint)
    where chat_id = ${key} and profile_id = ${userId}
  `;
}

type NewMessage = { body: string; doc?: RichDoc | null; imageKey?: string | null };

const addMessage = (sql: Db, chatId: string, senderId: string, message: NewMessage) => sql`
  insert into public.chat_messages (chat_id, sender_id, body, body_doc, image_key)
  values (${chatId}, ${senderId}, ${message.body}, ${docJson(sql, message.doc)}, ${message.imageKey ?? null})
`;

/**
 * Sends a message, starting the chat if it's the first. Callers check the sender uploaded its
 * picture. Returns false when they may not message each other.
 */
export async function sendMessage(sql: Db, args: { userId: string; otherId: string } & NewMessage): Promise<boolean> {
  return sql.begin(async (begun) => {
    const tx = begun as unknown as Db;
    const pair = await getPair(tx, args.userId, args.otherId);
    if (!pair || pair.blocked) return false;
    // Updating the row even when the chat exists locks it, so a chat's messages get their ids in
    // the order they're saved, and reading up to one never skips another.
    const [chat] = await tx<{ id: string }[]>`
      insert into public.chats (member_a, member_b)
      values (least(${args.userId}::uuid, ${args.otherId}::uuid), greatest(${args.userId}::uuid, ${args.otherId}::uuid))
      on conflict (member_a, member_b) do update set member_a = excluded.member_a
      returning id
    `;
    await addMessage(tx, chat!.id, args.userId, args);
    return true;
  }) as Promise<boolean>;
}

/**
 * Gives the member's reaction to one of a chat's messages after `from`, replacing any they gave
 * before, or with null takes it away. Not to what someone did to a group. Callers have checked the
 * member may write in the chat, and that it's one emoji (`isEmoji`).
 */
async function react(tx: Db, chatId: string, from: number, args: { userId: string; messageId: number; reaction: string | null }) {
  const changed = args.reaction
    ? await tx`
        insert into public.chat_message_reactions as r (message_id, profile_id, reaction)
        select id, ${args.userId}, ${args.reaction} from public.chat_messages
        where id = ${args.messageId} and chat_id = ${chatId} and id > ${from} and not event
        on conflict (message_id, profile_id) do update set reaction = excluded.reaction where r.reaction <> excluded.reaction
        returning r.message_id
      `
    : await tx`
        delete from public.chat_message_reactions r using public.chat_messages m
        where m.id = r.message_id and m.id = ${args.messageId} and m.chat_id = ${chatId} and m.id > ${from} and r.profile_id = ${args.userId}
        returning r.message_id
      `;
  if (changed.length) await tx`update public.chats set reaction_changes = reaction_changes + 1 where id = ${chatId}`;
}

type NewReaction = { userId: string; messageId: number; reaction: string | null };

/** Reacts to a message in a one-to-one chat. Returns false when they may not message each other. */
export async function reactInChat(sql: Db, args: { otherId: string } & NewReaction): Promise<boolean> {
  return sql.begin(async (begun) => {
    const tx = begun as unknown as Db;
    const pair = await getPair(tx, args.userId, args.otherId);
    if (!pair?.chatId || pair.blocked) return false;
    await react(tx, pair.chatId, 0, args);
    return true;
  }) as Promise<boolean>;
}

/** Who reacted to a message the member can see, the latest first, or nobody for any other message. */
export async function listMessageReactors(sql: Db, userId: string, messageId: number): Promise<Reactor[]> {
  return sql<Reactor[]>`
    select p.id, coalesce(${sql.unsafe(fullName("p"))}, 'A member') as name, p.avatar_key as "avatarKey", r.reaction as emoji
    from (${myChats(sql, userId)}) c
    join public.chat_messages m on m.chat_id = c.id and m.id > c.from_id
    join public.chat_message_reactions r on r.message_id = m.id
    join public.profiles p on p.id = r.profile_id
    where m.id = ${messageId}
    order by r.created_at desc, p.id
  `;
}

/** Whether a chat picture is in a message the member can see. */
export async function canSeeChatImage(sql: Db, userId: string, imageKey: string): Promise<boolean> {
  const rows = await sql`
    select 1 from (${myChats(sql, userId)}) c
    join public.chat_messages m on m.chat_id = c.id and m.id > c.from_id
    where m.image_key = ${imageKey}
    limit 1
  `;
  return rows.length > 0;
}

/** Whether the person in `alias` can be written to, or added to a group: a current member who allows messages. */
const takesMessages = (alias: string) => `${alias}.allow_messages and ${isCurrentMember(alias)}`;

/** Members the viewer can chat with whose name has a word starting with `query`. Names and pictures only. */
export async function findChatPeople(sql: Db, userId: string, query: string, limit = 8): Promise<FoundPerson[]> {
  const q = query.trim().slice(0, 60);
  if (!q) return [];
  const startsWord = `(^|\\s)${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
  return sql<FoundPerson[]>`
    select p.id, ${sql.unsafe(fullName("p"))} as name, p.avatar_key as "avatarKey", ${sql.unsafe(holdsAdminRole("p"))} as "isAdmin"
    from public.profiles p
    where p.id <> ${userId} and ${sql.unsafe(takesMessages("p"))}
      and ${sql.unsafe(fullName("p"))} ~* ${startsWord}
    order by lower(p.first_name), lower(p.last_name)
    limit ${limit}
  `;
}

export type GroupPerson = ChatPerson & {
  /** A current member of Limicon, so their profile opens. */
  current: boolean;
};

export type GroupChat = Messages & {
  id: string;
  name: string;
  /** The longest-standing first. */
  people: GroupPerson[];
  /** The longest-standing current member, who can remove people. */
  organizerId: string | null;
  /** The viewer has private messages off, so can't write or change the group. */
  blocked: boolean;
};

/** A group the member is in, with the messages since they joined; `before` pages back. Null for any other group. */
export async function getGroup(sql: Db, userId: string, chatId: string, before: number | null = null): Promise<GroupChat | null> {
  const [group] = await sql<{ name: string; from: number; blocked: boolean }[]>`
    select c.name, g.joined_after_id::int as from, not me.allow_messages as blocked
    from public.chats c
    join public.chat_group_members g on g.chat_id = c.id and g.profile_id = ${userId}
    join public.profiles me on me.id = g.profile_id
    where c.id = ${chatId}
  `;
  if (!group) return null;
  const [people, page] = await Promise.all([
    sql<GroupPerson[]>`
      select p.id, coalesce(${sql.unsafe(fullName("p"))}, 'A member') as name, p.avatar_key as "avatarKey",
             (${sql.unsafe(isCurrentMember("p"))}) as current
      from public.chat_group_members g join public.profiles p on p.id = g.profile_id
      where g.chat_id = ${chatId}
      order by g.id
    `,
    listMessages(sql, userId, chatId, group.from, before),
  ]);
  return { id: chatId, name: group.name, blocked: group.blocked, people, organizerId: organizerOf(people), ...page };
}

const organizerOf = (people: { id: string; current: boolean }[]) => people.find((p) => p.current)?.id ?? null;

/** Says in the group what someone did, for everyone in it to see. */
const addEvent = (sql: Db, chatId: string, actorId: string, body: string) => sql`
  insert into public.chat_messages (chat_id, sender_id, body, event) values (${chatId}, ${actorId}, ${body}, true)
`;

/** "Ada", "Ada and Grace", "Ada, Grace and Lin". */
const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Puts people in a group who can be and aren't already, from its next message on. Returns their names. */
async function join(tx: Db, chatId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await tx<{ name: string }[]>`
    with latest as (select coalesce(max(id), 0) as id from public.chat_messages where chat_id = ${chatId}),
    added as (
      insert into public.chat_group_members (chat_id, profile_id, joined_after_id, read_id)
      select ${chatId}, p.id, latest.id, latest.id
      from public.profiles p cross join latest
      where p.id = any(${ids}::uuid[]) and ${tx.unsafe(takesMessages("p"))}
      order by lower(p.first_name), lower(p.last_name), p.id
      on conflict (chat_id, profile_id) do nothing
      returning id, profile_id
    )
    select coalesce(${tx.unsafe(fullName("p"))}, 'A member') as name
    from added join public.profiles p on p.id = added.profile_id
    order by added.id
  `;
  return rows.map((r) => r.name);
}

export type GroupOutcome = { ok: true } | { ok: false; problem: string };

const MESSAGES_OFF = "Your private messages are off. Turn them on in Settings first.";
const NOT_ADDED = "Nobody was added. They may have turned off private messages, or be in the group already.";
const FULL = `A group can have up to ${GROUP_MAX} people.`;

/** Starts a group with its creator and `ids`, leaving out anyone who can't be written to. */
export async function createGroup(
  sql: Db,
  args: { userId: string; name: string; ids: string[] },
): Promise<{ ok: true; id: string } | { ok: false; problem: string }> {
  const ids = [...new Set(args.ids)].filter((id) => id !== args.userId);
  if (!ids.length) return { ok: false, problem: "Add at least one person." };
  if (ids.length >= GROUP_MAX) return { ok: false, problem: FULL };
  return sql.begin(async (begun) => {
    const tx = begun as unknown as Db;
    const [me] = await tx<{ allow: boolean }[]>`select allow_messages as allow from public.profiles where id = ${args.userId}`;
    if (!me?.allow) return { ok: false as const, problem: MESSAGES_OFF };
    // Checked before the group is made, so one nobody can join is never left behind.
    const reachable = await tx`select 1 from public.profiles p where p.id = any(${ids}::uuid[]) and ${tx.unsafe(takesMessages("p"))} limit 1`;
    if (!reachable.length) return { ok: false as const, problem: NOT_ADDED };
    const [chat] = await tx<{ id: string }[]>`insert into public.chats (name) values (${args.name}) returning id`;
    // First in, so they're its longest-standing member.
    await tx`
      insert into public.chat_group_members (chat_id, profile_id, joined_after_id, read_id) values (${chat!.id}, ${args.userId}, 0, 0)
    `;
    const names = await join(tx, chat!.id, ids);
    await addEvent(tx, chat!.id, args.userId, `started the group with ${listed(names)}`);
    return { ok: true as const, id: chat!.id };
  }) as Promise<{ ok: true; id: string } | { ok: false; problem: string }>;
}

type LockedGroup = { name: string; allow: boolean; people: { id: string; name: string; current: boolean }[] };

/**
 * Runs `work` on a group the member is in. It's locked first, so its messages get their ids in the
 * order they're saved, and nobody joins, leaves or is removed partway. Returns null for any other group.
 */
async function inGroup<T>(sql: Db, userId: string, chatId: string, work: (tx: Db, group: LockedGroup) => Promise<T>): Promise<T | null> {
  return sql.begin(async (begun) => {
    const tx = begun as unknown as Db;
    const [chat] = await tx<{ name: string }[]>`
      select name from public.chats where id = ${chatId} and name is not null for no key update
    `;
    if (!chat) return null;
    const people = await tx<(LockedGroup["people"][number] & { allow: boolean })[]>`
      select p.id, coalesce(${tx.unsafe(fullName("p"))}, 'A member') as name, (${tx.unsafe(isCurrentMember("p"))}) as current, p.allow_messages as allow
      from public.chat_group_members g join public.profiles p on p.id = g.profile_id
      where g.chat_id = ${chatId}
      order by g.id
    `;
    const me = people.find((p) => p.id === userId);
    return me ? work(tx, { name: chat.name, allow: me.allow, people }) : null;
  }) as Promise<T | null>;
}

/** Sends a message to a group. Callers check the sender uploaded its picture. Null when they aren't in it. */
export async function sendGroupMessage(sql: Db, args: { userId: string; chatId: string } & NewMessage): Promise<GroupOutcome | null> {
  return inGroup<GroupOutcome>(sql, args.userId, args.chatId, async (tx, group) => {
    if (!group.allow) return { ok: false, problem: MESSAGES_OFF };
    await addMessage(tx, args.chatId, args.userId, args);
    return { ok: true };
  });
}

/** Reacts to a group message the member can see. Null when they aren't in the group. */
export async function reactInGroup(sql: Db, args: { chatId: string } & NewReaction): Promise<GroupOutcome | null> {
  return inGroup<GroupOutcome>(sql, args.userId, args.chatId, async (tx, group) => {
    if (!group.allow) return { ok: false, problem: MESSAGES_OFF };
    const [me] = await tx<{ from: number }[]>`
      select joined_after_id::int as from from public.chat_group_members where chat_id = ${args.chatId} and profile_id = ${args.userId}
    `;
    await react(tx, args.chatId, me!.from, args);
    return { ok: true };
  });
}

/** Adds people to a group, for anyone in it. They see only what's said from then on. */
export async function addToGroup(sql: Db, args: { userId: string; chatId: string; ids: string[] }): Promise<GroupOutcome | null> {
  return inGroup<GroupOutcome>(sql, args.userId, args.chatId, async (tx, group) => {
    if (!group.allow) return { ok: false, problem: MESSAGES_OFF };
    const ids = [...new Set(args.ids)].filter((id) => !group.people.some((p) => p.id === id));
    if (group.people.length + ids.length > GROUP_MAX) return { ok: false, problem: FULL };
    const names = await join(tx, args.chatId, ids);
    if (!names.length) return { ok: false, problem: NOT_ADDED };
    await addEvent(tx, args.chatId, args.userId, `added ${listed(names)}`);
    return { ok: true };
  });
}

/** Renames a group, for anyone in it. */
export async function renameGroup(sql: Db, args: { userId: string; chatId: string; name: string }): Promise<GroupOutcome | null> {
  return inGroup<GroupOutcome>(sql, args.userId, args.chatId, async (tx, group) => {
    if (!group.allow) return { ok: false, problem: MESSAGES_OFF };
    if (group.name === args.name) return { ok: true };
    await tx`update public.chats set name = ${args.name} where id = ${args.chatId}`;
    await addEvent(tx, args.chatId, args.userId, `named the group “${args.name}”`);
    return { ok: true };
  });
}

/** Removes someone else from a group, for its organizer. They can't read it any more. */
export async function removeFromGroup(sql: Db, args: { userId: string; chatId: string; personId: string }): Promise<GroupOutcome | null> {
  return inGroup<GroupOutcome>(sql, args.userId, args.chatId, async (tx, group) => {
    if (organizerOf(group.people) !== args.userId || args.personId === args.userId) {
      return { ok: false, problem: "Only the group's organizer can remove people." };
    }
    const person = group.people.find((p) => p.id === args.personId);
    if (!person) return { ok: true };
    await tx`delete from public.chat_group_members where chat_id = ${args.chatId} and profile_id = ${args.personId}`;
    await addEvent(tx, args.chatId, args.userId, `removed ${person.name}`);
    return { ok: true };
  });
}

/** Takes the member out of a group, which they can't read any more. Their messages stay. */
export async function leaveGroup(sql: Db, args: { userId: string; chatId: string }): Promise<GroupOutcome | null> {
  return inGroup<GroupOutcome>(sql, args.userId, args.chatId, async (tx) => {
    await tx`delete from public.chat_group_members where chat_id = ${args.chatId} and profile_id = ${args.userId}`;
    await addEvent(tx, args.chatId, args.userId, "left the group");
    return { ok: true };
  });
}
