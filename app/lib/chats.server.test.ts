import { describe, expect, test } from "vitest";

import { CHAT_PAGE, openChatWith } from "./chats";
import { countUnreadMessages, findChatPeople, getChat, latestMessageId, listChats, markChatRead, sendMessage } from "./chats.server";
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
      expect(await latestMessageId(tx, alan, ada)).toBe(0);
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
      expect((await listChats(tx, ada)).map((c) => [c.person.name, c.lastBody, c.unread])).toEqual([["Alan", "Three", 1], ["Grace", "Two", 2]]);

      const [first, second] = (await getChat(tx, ada, grace))!.messages;
      await markChatRead(tx, ada, grace, first!.id);
      expect(await countUnreadMessages(tx, ada, alan)).toBe(1);
      await markChatRead(tx, ada, grace, second!.id);
      // An older page open elsewhere never makes read messages new again.
      await markChatRead(tx, ada, grace, first!.id);
      expect(await countUnreadMessages(tx, ada, alan)).toBe(0);

      await send(tx, ada, grace, "Four");
      expect((await listChats(tx, ada))[0]).toMatchObject({ person: { name: "Grace" }, lastIsMine: true, unread: 0 });
      expect(await latestMessageId(tx, grace, ada)).toBe((await getChat(tx, ada, grace))!.messages.at(-1)!.id);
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
});
