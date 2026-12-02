import { describe, expect, test } from "vitest";

import { CHAT_PAGE, GROUP_MAX, GROUP_NAME_MAX, openChatWith, readGroupName, readMessageId } from "./chats";
import {
  addToGroup,
  canSeeChatImage,
  chatVersion,
  countUnreadMessages,
  createGroup,
  findChatPeople,
  getChat,
  getGroup,
  leaveGroup,
  listChats,
  listMessageReactors,
  markChatRead,
  reactInChat,
  reactInGroup,
  removeFromGroup,
  renameGroup,
  sendGroupMessage,
  sendMessage,
} from "./chats.server";
import type { Db } from "./db.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, firstName: string, member = true) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${firstName} where id = ${user!.id}`;
  if (member) await tx`insert into public.admin_permissions (profile_id, permission) values (${user!.id}, 'full')`;
  return user!.id;
}

const send = (tx: Db, userId: string, otherId: string, body: string) => sendMessage(tx, { userId, otherId, body });
const bodies = async (tx: Db, userId: string, otherId: string) => (await getChat(tx, userId, otherId))?.messages.map((m) => [m.mine, m.body]);

describe("chats", () => {
  test("two members share one chat, whoever writes first, and nobody else is in it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      // An admin, as every account here is, and still not let in.
      const alan = await account(tx, "Alan");
      expect((await getChat(tx, ada, grace))!.messages).toEqual([]);
      expect(await listChats(tx, ada)).toEqual([]);

      expect(await send(tx, ada, grace, "Hi Grace")).toBe(true);
      expect(await send(tx, grace, ada, "Hi Ada")).toBe(true);
      expect(await bodies(tx, ada, grace)).toEqual([[true, "Hi Grace"], [false, "Hi Ada"]]);
      expect(await bodies(tx, grace, ada)).toEqual([[false, "Hi Grace"], [true, "Hi Ada"]]);
      expect(await tx`select 1 from public.chats where ${ada} in (member_a, member_b)`).toHaveLength(1);

      expect(await bodies(tx, alan, ada)).toEqual([]);
      expect(await listChats(tx, alan)).toEqual([]);
      expect(await countUnreadMessages(tx, alan)).toBe(0);
      expect(await chatVersion(tx, alan, ada)).toBe("0-0");
      expect(await tx`select 1 from public.change_log where table_name in ('chats', 'chat_messages')`).toHaveLength(0);
    });
  });

  test("counts unread messages until they're read, and lists the latest chat first", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const alan = await account(tx, "Alan");
      await send(tx, grace, ada, "One");
      await send(tx, grace, ada, "Two");
      await send(tx, alan, ada, "Three");
      expect(await countUnreadMessages(tx, ada)).toBe(3);
      expect(await countUnreadMessages(tx, ada, grace)).toBe(1);
      expect(await countUnreadMessages(tx, grace)).toBe(0);
      expect((await listChats(tx, ada)).map((c) => [c.person?.name, c.lastBody, c.unread])).toEqual([["Alan", "Three", 1], ["Grace", "Two", 2]]);

      const [first, second] = (await getChat(tx, ada, grace))!.messages;
      await markChatRead(tx, ada, grace, first!.id);
      expect(await countUnreadMessages(tx, ada, alan)).toBe(1);
      await markChatRead(tx, ada, grace, second!.id);
      // An older page open elsewhere never makes read messages new again.
      await markChatRead(tx, ada, grace, first!.id);
      expect(await countUnreadMessages(tx, ada, alan)).toBe(0);

      await send(tx, ada, grace, "Four");
      expect((await listChats(tx, ada))[0]).toMatchObject({ person: { name: "Grace" }, lastIsMine: true, unread: 0 });
      expect(await chatVersion(tx, grace, ada)).toBe(`${(await getChat(tx, ada, grace))!.messages.at(-1)!.id}-0`);
    });
  });

  test("only current members who both allow messages can write, and earlier messages stay readable", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const visitor = await account(tx, "Vic", false);
      const allow = (id: string, on: boolean) => tx`update public.profiles set allow_messages = ${on} where id = ${id}`;
      expect(await send(tx, ada, ada, "Me")).toBe(false);
      expect(await send(tx, ada, visitor, "Hello")).toBe(false);
      expect(await getChat(tx, ada, visitor)).toBeNull();
      expect(await getChat(tx, ada, crypto.randomUUID())).toBeNull();
      await send(tx, ada, grace, "Hello");

      await allow(grace, false);
      expect(await send(tx, ada, grace, "Again")).toBe(false);
      expect(await send(tx, grace, ada, "Again")).toBe(false);
      expect((await getChat(tx, ada, grace))!.blocked).toBe("theirs");
      expect((await getChat(tx, grace, ada))!.blocked).toBe("mine");

      await allow(grace, true);
      await tx`update public.profiles set deactivated_at = now() where id = ${grace}`;
      expect(await getChat(tx, ada, grace)).toMatchObject({ blocked: "theirs", messages: [{ body: "Hello" }] });
      expect(await send(tx, ada, grace, "Again")).toBe(false);
    });
  });

  test("pages back through earlier messages, and keeps them when an account is deleted", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      for (let i = 0; i <= CHAT_PAGE; i++) await send(tx, ada, grace, `Message ${i}`);
      const latest = (await getChat(tx, ada, grace))!;
      expect([latest.messages.length, latest.messages[0]!.body, latest.more]).toEqual([CHAT_PAGE, "Message 1", true]);
      const earlier = (await getChat(tx, ada, grace, latest.messages[0]!.id))!;
      expect([earlier.messages.map((m) => m.body), earlier.more]).toEqual([["Message 0"], false]);

      await tx`delete from auth.users where id = ${ada}`;
      const [kept] = await tx`
        select count(*)::int as count from public.chat_messages m join public.chats c on c.id = m.chat_id
        where c.member_a = ${grace} or c.member_b = ${grace}
      `;
      expect(kept!.count).toBe(CHAT_PAGE + 1);
      expect(await countUnreadMessages(tx, grace)).toBe(0);
    });
  });

  test("New chat finds other members by name, leaving out people who can't be written to", async () => {
    await inRolledBackTransaction(async (tx) => {
      const name = `Zed${crypto.randomUUID().slice(0, 8)}`;
      const me = await account(tx, name);
      const other = await account(tx, name);
      const closed = await account(tx, name);
      await account(tx, name, false);
      await tx`update public.profiles set allow_messages = false where id = ${closed}`;
      expect((await findChatPeople(tx, me, name.toLowerCase())).map((p) => p.id)).toEqual([other]);
      expect(await findChatPeople(tx, me, " ")).toEqual([]);
    });
  });

  test("knows which page opens a chat's latest messages", () => {
    const id = crypto.randomUUID();
    expect(openChatWith(`https://limicon.test/members/chats/${id}`)).toBe(id);
    expect(openChatWith(`https://limicon.test/members/chats/${id}.data?_routes=x`)).toBe(id);
    expect(openChatWith(`https://limicon.test/members/chats/${id}?before=5`)).toBeNull();
    expect(openChatWith("https://limicon.test/members/chats")).toBeNull();
  });

  test("knows which page opens a group's latest messages", () => {
    const id = crypto.randomUUID();
    expect(openChatWith(`https://limicon.test/members/chats/groups/${id}.data`)).toBe(id);
    expect(openChatWith(`https://limicon.test/members/chats/groups/${id}?before=5`)).toBeNull();
    expect(readGroupName("  Seed \n swap ")).toBe("Seed swap");
    expect(readGroupName(" ")).toBeNull();
    expect(readGroupName("x".repeat(GROUP_NAME_MAX + 1))).toBeNull();
  });
});

describe("group chats", () => {
  const lastId = async (tx: Db, userId: string, chatId: string) => (await getGroup(tx, userId, chatId))!.messages.at(-1)!.id;
  async function group(tx: Db, userId: string, ...ids: string[]) {
    const started = await createGroup(tx, { userId, name: "Gardeners", ids });
    if (!started.ok) throw new Error(started.problem);
    return started.id;
  }
  const say = (tx: Db, userId: string, chatId: string, body: string) => sendGroupMessage(tx, { userId, chatId, body });
  const said = async (tx: Db, userId: string, chatId: string) =>
    (await getGroup(tx, userId, chatId))?.messages.map((m) => (m.event ? `${m.sender.name} ${m.body}` : `${m.sender.name}: ${m.body}`));

  test("only the people in a group can read or change it, admins included, and it isn't archived", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const lin = await account(tx, "Lin");
      // An admin, as every account here is, and still not let in.
      const alan = await account(tx, "Alan");
      const id = await group(tx, ada, grace, lin, ada, grace);
      expect(await countUnreadMessages(tx, grace)).toBe(1);
      await say(tx, ada, id, "Hello all");
      await say(tx, grace, id, "Hello Ada");
      expect(await said(tx, lin, id)).toEqual(["Ada started the group with Grace and Lin", "Ada: Hello all", "Grace: Hello Ada"]);
      expect(await getGroup(tx, lin, id)).toMatchObject({ organizerId: ada, people: [{ name: "Ada" }, { name: "Grace" }, { name: "Lin" }] });

      expect(await getGroup(tx, alan, id)).toBeNull();
      expect(await listChats(tx, alan)).toEqual([]);
      expect(await chatVersion(tx, alan, id)).toBe("0-0");
      expect(await countUnreadMessages(tx, alan)).toBe(0);
      expect(await say(tx, alan, id, "Let me in")).toBeNull();
      expect(await addToGroup(tx, { userId: alan, chatId: id, ids: [alan] })).toBeNull();
      expect(await renameGroup(tx, { userId: alan, chatId: id, name: "Mine" })).toBeNull();
      expect(await removeFromGroup(tx, { userId: alan, chatId: id, personId: ada })).toBeNull();
      expect(await leaveGroup(tx, { userId: alan, chatId: id })).toBeNull();
      expect(await tx`
        select 1 from public.change_log where table_name in ('chats', 'chat_messages', 'chat_group_members', 'chat_message_reactions')
      `).toHaveLength(0);
    });
  });

  test("groups and one-to-one chats are listed together, each read on its own", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const id = await group(tx, ada, grace);
      await say(tx, ada, id, "To the group");
      await send(tx, ada, grace, "Just to you");
      expect((await listChats(tx, grace)).map((c) => [c.group?.name ?? c.person?.name, c.lastSender, c.lastBody, c.unread])).toEqual([
        ["Ada", "Ada", "Just to you", 1],
        ["Gardeners", "Ada", "To the group", 2],
      ]);
      expect((await listChats(tx, grace))[1]!.group).toEqual({ id, name: "Gardeners", people: 2 });
      expect(await countUnreadMessages(tx, grace, id)).toBe(1);
      const latest = await lastId(tx, grace, id);
      await markChatRead(tx, grace, id, latest);
      await markChatRead(tx, grace, id, 1);
      expect(await countUnreadMessages(tx, grace)).toBe(1);
      expect(await countUnreadMessages(tx, grace, ada)).toBe(0);
    });
  });

  test("people who join see only what's said from then on, and people who go see nothing", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const lin = await account(tx, "Lin");
      const id = await group(tx, ada, grace);
      const before = `chat/${crypto.randomUUID()}.gif`;
      const after = `chat/${crypto.randomUUID()}.png`;
      await sendGroupMessage(tx, { userId: ada, chatId: id, body: "", imageKey: before });
      expect(await addToGroup(tx, { userId: grace, chatId: id, ids: [lin, ada] })).toEqual({ ok: true });
      await sendGroupMessage(tx, { userId: ada, chatId: id, body: "Welcome", imageKey: after });

      expect(await said(tx, lin, id)).toEqual(["Grace added Lin", "Ada: Welcome"]);
      expect((await getGroup(tx, lin, id, await lastId(tx, lin, id)))!.messages.map((m) => m.body)).toEqual(["added Lin"]);
      expect(await countUnreadMessages(tx, lin)).toBe(2);
      expect([await canSeeChatImage(tx, lin, before), await canSeeChatImage(tx, lin, after)]).toEqual([false, true]);
      expect(await canSeeChatImage(tx, grace, before)).toBe(true);

      expect(await removeFromGroup(tx, { userId: grace, chatId: id, personId: lin })).toMatchObject({ ok: false });
      expect(await removeFromGroup(tx, { userId: ada, chatId: id, personId: ada })).toMatchObject({ ok: false });
      expect(await removeFromGroup(tx, { userId: ada, chatId: id, personId: lin })).toEqual({ ok: true });
      expect(await getGroup(tx, lin, id)).toBeNull();
      expect(await canSeeChatImage(tx, lin, after)).toBe(false);
      expect(await countUnreadMessages(tx, lin)).toBe(0);

      // Once the organizer leaves, the next longest there can remove people.
      expect(await leaveGroup(tx, { userId: ada, chatId: id })).toEqual({ ok: true });
      expect(await getGroup(tx, ada, id)).toBeNull();
      expect(await getGroup(tx, grace, id)).toMatchObject({ organizerId: grace, people: [{ name: "Grace" }] });
      expect((await said(tx, grace, id))!.slice(-2)).toEqual(["Ada removed Lin", "Ada left the group"]);
    });
  });

  test("a deactivated organizer passes the role on, and renaming a group says who did", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const id = await group(tx, ada, grace);
      await tx`update public.profiles set deactivated_at = now() where id = ${ada}`;
      expect(await getGroup(tx, grace, id)).toMatchObject({ organizerId: grace, people: [{ current: false }, { current: true }] });
      expect(await renameGroup(tx, { userId: grace, chatId: id, name: "Seed swap" })).toEqual({ ok: true });
      expect(await renameGroup(tx, { userId: grace, chatId: id, name: "Seed swap" })).toEqual({ ok: true });
      expect((await said(tx, grace, id))!.slice(1)).toEqual(["Grace named the group “Seed swap”"]);
    });
  });

  test("leaves out people who can't be written to, and those with messages off can read but not write", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const closed = await account(tx, "Closed");
      const visitor = await account(tx, "Vic", false);
      await tx`update public.profiles set allow_messages = false where id = ${closed}`;
      for (const ids of [[], [ada], [closed, visitor]]) {
        expect(await createGroup(tx, { userId: ada, name: "Nobody", ids })).toMatchObject({ ok: false });
      }
      expect(await createGroup(tx, { userId: closed, name: "Mine", ids: [ada] })).toMatchObject({ ok: false });
      expect(await createGroup(tx, { userId: ada, name: "Big", ids: Array.from({ length: GROUP_MAX }, () => crypto.randomUUID()) })).toMatchObject({ ok: false });
      expect(await listChats(tx, ada)).toEqual([]);

      const id = await group(tx, ada, grace, closed, visitor);
      expect((await getGroup(tx, ada, id))!.people.map((p) => p.name)).toEqual(["Ada", "Grace"]);
      expect(await addToGroup(tx, { userId: ada, chatId: id, ids: [closed] })).toMatchObject({ ok: false });

      await tx`update public.profiles set allow_messages = false where id = ${grace}`;
      expect(await say(tx, grace, id, "Hello")).toMatchObject({ ok: false });
      expect(await getGroup(tx, grace, id)).toMatchObject({ blocked: true, messages: [{ event: true }] });
      expect(await leaveGroup(tx, { userId: grace, chatId: id })).toEqual({ ok: true });
    });
  });
});

test("a picture in a one-to-one chat is only for the two people in it", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await account(tx, "Ada");
    const grace = await account(tx, "Grace");
    const alan = await account(tx, "Alan");
    const imageKey = `chat/${crypto.randomUUID()}.gif`;
    expect(await sendMessage(tx, { userId: ada, otherId: grace, body: "", imageKey })).toBe(true);
    expect((await getChat(tx, grace, ada))!.messages).toMatchObject([{ body: "", imageKey }]);
    expect((await listChats(tx, grace))[0]).toMatchObject({ lastBody: "", lastImage: true });
    const seen = [];
    for (const id of [ada, grace, alan]) seen.push(await canSeeChatImage(tx, id, imageKey));
    expect(seen).toEqual([true, true, false]);
  });
});

describe("reactions to messages", () => {
  test("each person has one per message, and every change to them changes the chat's version", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      // An admin, as every account here is, and still not let in.
      const alan = await account(tx, "Alan");
      expect(await reactInChat(tx, { userId: ada, otherId: grace, messageId: 1, reaction: "👍" })).toBe(false);
      await send(tx, ada, grace, "Hello");
      const message = async (userId: string, otherId: string) => (await getChat(tx, userId, otherId))!.messages[0]!;
      const { id: messageId } = await message(ada, grace);
      const react = (userId: string, otherId: string, reaction: string | null) => reactInChat(tx, { userId, otherId, messageId, reaction });
      const versions = [await chatVersion(tx, ada, grace)];
      for (const [userId, otherId, reaction] of [[ada, grace, "👍"], [grace, ada, "👍"], [grace, ada, "🌱"], [grace, ada, null]] as const) {
        expect(await react(userId, otherId, reaction)).toBe(true);
        versions.push(await chatVersion(tx, ada, grace));
      }
      expect(new Set(versions).size).toBe(5);
      // Nothing changes when it's the same again.
      await react(ada, grace, "👍");
      await react(grace, ada, null);
      expect(await chatVersion(tx, ada, grace)).toBe(versions.at(-1));
      expect((await message(grace, ada)).reactions).toEqual({ counts: [{ emoji: "👍", count: 1 }], mine: null });
      expect((await message(ada, grace)).reactions.mine).toBe("👍");
      expect(await listMessageReactors(tx, grace, messageId)).toMatchObject([{ id: ada, name: "Ada", emoji: "👍" }]);
      // A reaction isn't a new message.
      expect(await countUnreadMessages(tx, ada)).toBe(0);

      expect(await listMessageReactors(tx, alan, messageId)).toEqual([]);
      await send(tx, alan, ada, "Hi");
      await reactInChat(tx, { userId: alan, otherId: ada, messageId, reaction: "😮" });
      await reactInChat(tx, { userId: alan, otherId: ada, messageId, reaction: null });
      expect((await message(ada, grace)).reactions.counts).toEqual([{ emoji: "👍", count: 1 }]);
      expect(await tx`select 1 from public.change_log where table_name = 'chat_message_reactions'`).toHaveLength(0);

      await tx`update public.profiles set allow_messages = false where id = ${grace}`;
      expect(await react(ada, grace, "❤️")).toBe(false);
      expect(await react(grace, ada, "❤️")).toBe(false);
      expect((await message(grace, ada)).reactions.counts).toEqual([{ emoji: "👍", count: 1 }]);
    });
  });

  test("in a group, people react only to messages they can see, and not to what someone did", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const lin = await account(tx, "Lin");
      const alan = await account(tx, "Alan");
      const started = await createGroup(tx, { userId: ada, name: "Gardeners", ids: [grace] });
      const chatId = started.ok ? started.id : "";
      await sendGroupMessage(tx, { userId: ada, chatId, body: "Before Lin" });
      const [event, before] = (await getGroup(tx, ada, chatId))!.messages;
      await addToGroup(tx, { userId: ada, chatId, ids: [lin] });
      await sendGroupMessage(tx, { userId: ada, chatId, body: "After Lin" });
      const after = (await getGroup(tx, lin, chatId))!.messages.at(-1)!;
      const react = (userId: string, messageId: number, reaction: string | null = "👍") => reactInGroup(tx, { userId, chatId, messageId, reaction });
      const counts = async (id: number) => (await getGroup(tx, ada, chatId))!.messages.find((m) => m.id === id)!.reactions.counts;

      expect(await react(grace, before!.id)).toEqual({ ok: true });
      await react(lin, before!.id);
      await react(lin, after.id);
      await react(ada, event!.id);
      expect(await counts(before!.id)).toEqual([{ emoji: "👍", count: 1 }]);
      expect(await counts(after.id)).toEqual([{ emoji: "👍", count: 1 }]);
      expect(await counts(event!.id)).toEqual([]);
      expect(await listMessageReactors(tx, lin, before!.id)).toEqual([]);
      expect(await listMessageReactors(tx, lin, after.id)).toMatchObject([{ name: "Lin" }]);

      expect(await react(alan, after.id)).toBeNull();
      expect(await listMessageReactors(tx, alan, after.id)).toEqual([]);
      await removeFromGroup(tx, { userId: ada, chatId, personId: lin });
      expect(await react(lin, after.id, null)).toBeNull();
      expect(await listMessageReactors(tx, lin, after.id)).toEqual([]);
      expect(await chatVersion(tx, lin, chatId)).toBe("0-0");

      await tx`update public.profiles set allow_messages = false where id = ${grace}`;
      expect(await react(grace, after.id)).toMatchObject({ ok: false });
    });
  });

  test("reads a message's id", () => {
    expect(readMessageId("42")).toBe(42);
    for (const value of ["0", "-1", "1.5", "x", "", "9".repeat(16), null]) expect(readMessageId(value)).toBeNull();
  });
});
