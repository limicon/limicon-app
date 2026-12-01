/**
 * Data access for private chats between two members (docs/feature-community.md → Chats). Every
 * function takes the signed-in member's id and reaches only chats they're in. Nobody else may
 * read a chat, admins included (PRD MSG-5), so nothing else queries these tables.
 */
import { docJson } from "~/lib/community.server";
import { CHAT_PAGE } from "~/lib/chats";
import type { Db } from "~/lib/db.server";
import { isCurrentMember } from "~/lib/profiles.server";
import type { RichDoc } from "~/lib/rich-text";

const fullName = (alias: string) => `nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

export type ChatPerson = { id: string; name: string; avatarKey: string | null };

export type ChatSummary = {
  person: ChatPerson;
  lastBody: string;
  lastIsMine: boolean;
  lastAt: Date;
  unread: number;
};

/** The member's side of each of their chats: who it's with, and the last message they've read. */
const myChats = (sql: Db, userId: string) => sql`
  select id, case when member_a = ${userId} then member_b else member_a end as other_id,
         case when member_a = ${userId} then a_read_id else b_read_id end as read_id
  from public.chats
  where member_a = ${userId} or member_b = ${userId}
`;

/** The member's chats, the one with the latest message first. */
export async function listChats(sql: Db, userId: string): Promise<ChatSummary[]> {
  return sql<ChatSummary[]>`
    select json_build_object('id', p.id, 'name', coalesce(${sql.unsafe(fullName("p"))}, 'A member'), 'avatarKey', p.avatar_key) as person,
           left(last.body, 140) as "lastBody", coalesce(last.sender_id = ${userId}, false) as "lastIsMine", last.created_at as "lastAt",
           (select count(*) from public.chat_messages m
            where m.chat_id = c.id and m.id > c.read_id and m.sender_id is distinct from ${userId})::int as unread
    from (${myChats(sql, userId)}) c
    join public.profiles p on p.id = c.other_id
    cross join lateral (
      select * from public.chat_messages m where m.chat_id = c.id order by m.id desc limit 1
    ) last
    order by last.id desc
  `;
}

/**
 * How many messages the member hasn't read, for the number on the chat icon. `except` leaves out
 * the chat with that person, which the page being opened marks read.
 */
export async function countUnreadMessages(sql: Db, userId: string, except: string | null = null): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count
    from (${myChats(sql, userId)}) c
    join public.chat_messages m on m.chat_id = c.id and m.id > c.read_id
    where c.other_id is not null and m.sender_id is distinct from ${userId}
      and (${except}::uuid is null or c.other_id <> ${except}::uuid)
  `;
  return row!.count;
}

export type ChatMessage = { id: number; mine: boolean; body: string; doc: RichDoc | null; createdAt: Date };

export type Chat = {
  person: ChatPerson;
  /** Why the member can't write here now, if they can't. */
  blocked: "mine" | "theirs" | null;
  /** Oldest first. */
  messages: ChatMessage[];
  /** There are messages before these. */
  more: boolean;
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
  const rows = pair.chatId
    ? await sql<ChatMessage[]>`
        select id::int as id, coalesce(sender_id = ${userId}, false) as mine, body, body_doc as doc, created_at as "createdAt"
        from public.chat_messages
        where chat_id = ${pair.chatId} and (${before}::bigint is null or id < ${before}::bigint)
        order by chat_messages.id desc
        limit ${CHAT_PAGE + 1}
      `
    : [];
  return { person: pair.person, blocked: pair.blocked, messages: rows.slice(0, CHAT_PAGE).reverse(), more: rows.length > CHAT_PAGE };
}

/** The id of the latest message in the member's chat with someone, or 0, so an open chat knows to reload. */
export async function latestMessageId(sql: Db, userId: string, otherId: string): Promise<number> {
  const [row] = await sql<{ id: number }[]>`
    select coalesce(max(m.id), 0)::int as id
    from (${myChats(sql, userId)}) c join public.chat_messages m on m.chat_id = c.id
    where c.other_id = ${otherId}
  `;
  return row!.id;
}

/** Marks the member's chat with someone read, up to the last message they were shown. */
export async function markChatRead(sql: Db, userId: string, otherId: string, upTo: number): Promise<void> {
  await sql`
    update public.chats
    set a_read_id = case when member_a = ${userId} then greatest(a_read_id, ${upTo}::bigint) else a_read_id end,
        b_read_id = case when member_b = ${userId} then greatest(b_read_id, ${upTo}::bigint) else b_read_id end
    where member_a = least(${userId}::uuid, ${otherId}::uuid) and member_b = greatest(${userId}::uuid, ${otherId}::uuid)
  `;
}

/** Sends a message, starting the chat if it's the first. Returns false when they may not message each other. */
export async function sendMessage(sql: Db, args: { userId: string; otherId: string; body: string; doc?: RichDoc | null }): Promise<boolean> {
  return sql.begin(async (tx) => {
    const pair = await getPair(tx as unknown as Db, args.userId, args.otherId);
    if (!pair || pair.blocked) return false;
    // Updating the row even when the chat exists locks it, so a chat's messages get their ids in
    // the order they're saved, and reading up to one never skips another.
    const [chat] = await tx<{ id: string }[]>`
      insert into public.chats (member_a, member_b)
      values (least(${args.userId}::uuid, ${args.otherId}::uuid), greatest(${args.userId}::uuid, ${args.otherId}::uuid))
      on conflict (member_a, member_b) do update set member_a = excluded.member_a
      returning id
    `;
    await tx`
      insert into public.chat_messages (chat_id, sender_id, body, body_doc)
      values (${chat!.id}, ${args.userId}, ${args.body}, ${docJson(tx, args.doc)})
    `;
    return true;
  }) as Promise<boolean>;
}

/** Members the viewer can start a chat with whose name has a word starting with `query`. Names and pictures only. */
export async function findChatPeople(sql: Db, userId: string, query: string, limit = 8): Promise<ChatPerson[]> {
  const q = query.trim().slice(0, 60);
  if (!q) return [];
  const startsWord = `(^|\\s)${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`;
  return sql<ChatPerson[]>`
    select p.id, ${sql.unsafe(fullName("p"))} as name, p.avatar_key as "avatarKey"
    from public.profiles p
    where p.id <> ${userId} and p.allow_messages and ${sql.unsafe(isCurrentMember("p"))}
      and ${sql.unsafe(fullName("p"))} ~* ${startsWord}
    order by lower(p.first_name), lower(p.last_name)
    limit ${limit}
  `;
}
