import { describe, expect, test } from "vitest";

import { setUserRoles } from "./admin-roles.server";
import type { Db } from "./db.server";
import { parseInbound } from "./inbox";
import { plainToRichText } from "./rich-text";
import {
  canSeeThread,
  claimThread,
  countUnread,
  createComposedThread,
  createContactThread,
  deleteThread,
  getReplyDraft,
  getThread,
  listDrafts,
  listForwards,
  listInboxAdmins,
  listMessages,
  listThreads,
  markUnread,
  openThread,
  purgeDeletedThreads,
  reassign,
  receiveInbound,
  recordForward,
  recordReply,
  restoreThread,
  saveComposeDraft,
  saveReplyDraft,
  searchRecipients,
  saveTopicWatchers,
  setReplied,
  setStar,
  takeBackForward,
} from "./inbox.server";
import { flagEmail, getTask } from "./tasks.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, first: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`inbox-test-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${first} where id = ${user!.id}`;
  return user!.id;
}

const contact = (subject: "tech" | "tickets", email = "ada@example.org") => ({ name: "Ada", email, subject, message: "Can you help?" });

describe("the team inbox", () => {
  test("lists Admins and inbox roles; shows unowned email to its subject's watchers and owned email to its people", async () => {
    await inRolledBackTransaction(async (tx) => {
      // Only this test's threads and watchers: earlier rows in the local database stay out.
      await tx`delete from public.inbox_threads`;
      await tx`delete from public.inbox_topic_watchers`;
      const ada = await account(tx, "Ada");
      const bo = await account(tx, "Bo");
      const cy = await account(tx, "Cy");
      await setUserRoles(tx, ada, ["full"], ada);
      await tx`insert into public.admin_roles (key, name, privileges) values ('mail_test', 'Mail test', '{inbox}')`;
      await setUserRoles(tx, bo, ["mail_test"], ada);
      await setUserRoles(tx, cy, ["mail_test"], ada);
      const admins = (await listInboxAdmins(tx)).map((a) => a.id);
      expect(admins).toEqual(expect.arrayContaining([ada, bo, cy]));

      const tech = (await createContactThread(tx, contact("tech"), null)).id;
      const tickets = (await createContactThread(tx, contact("tickets"), "other@example.org")).id;
      expect((await listMessages(tx, tickets))[0]!.body).toContain("signed in as other@example.org");
      const mine = async (who: string) => (await listThreads(tx, { viewer: who, folder: "inbox", all: false })).map((t) => t.id);

      // Nobody watches anything yet, so everyone sees every unowned email.
      expect(await mine(bo)).toEqual([tickets, tech]);
      await saveTopicWatchers(tx, [{ topic: "tickets", profileId: bo }, { topic: "tickets", profileId: cy }, { topic: "tech", profileId: ada }]);
      // Tech has one watcher, so its emails are Ada's, waiting for her to open them.
      expect(await getThread(tx, tech, ada)).toMatchObject({ assignedTo: ada, readAt: null });
      expect(await mine(bo)).toEqual([tickets]);
      expect(await mine(cy)).toEqual([tickets]);
      expect(await countUnread(tx, bo)).toBe(1);
      expect((await listThreads(tx, { viewer: bo, folder: "inbox", all: true })).map((t) => t.id)).toEqual([tickets, tech]);
      expect((await listThreads(tx, { viewer: bo, folder: "inbox", all: true, search: "help" })).length).toBe(2);
      expect((await listThreads(tx, { viewer: bo, folder: "inbox", all: true, search: "zzz" })).length).toBe(0);
      const newTech = (await createContactThread(tx, contact("tech"), null)).id;
      expect(await getThread(tx, newTech, ada)).toMatchObject({ assignedTo: ada });

      // Reading doesn't take it; replying does, and then only the owner and repliers see it.
      await openThread(tx, tickets, cy);
      expect(await getThread(tx, tickets, cy)).toMatchObject({ assignedTo: null });
      await recordReply(tx, tickets, bo, { toEmail: "ada@example.org", body: "Sure", bodyRich: null });
      expect(await getThread(tx, tickets, bo)).toMatchObject({ assignedTo: bo });
      expect(await mine(cy)).toEqual([]);
      // A second reply by mistake includes Cy, but Bo keeps it.
      await recordReply(tx, tickets, cy, { toEmail: "ada@example.org", body: "Also sure", bodyRich: null });
      expect(await getThread(tx, tickets, cy)).toMatchObject({ assignedTo: bo });
      expect(await mine(cy)).toEqual([tickets]);
    });
  });

  test("reading needs an owner; Assign to me, drafts and Replied take it; only the owner reassigns", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.inbox_topic_watchers`;
      const ada = await account(tx, "Ada");
      const bo = await account(tx, "Bo");
      const id = (await createContactThread(tx, contact("tech"), null)).id;

      expect(await openThread(tx, id, ada)).toBe(false);
      expect(await getThread(tx, id, ada)).toMatchObject({ assignedTo: null, readAt: null });
      expect(await claimThread(tx, id, ada)).toBe(true);
      expect(await claimThread(tx, id, bo)).toBe(false);
      expect(await getThread(tx, id, ada)).toMatchObject({ assignedTo: ada, assignedName: "Ada", readByName: "Ada", repliedAt: null });

      // Bo can't take it or hand it on; Ada can give it to him, unread until he opens it.
      expect(await reassign(tx, id, bo, bo)).toBe(false);
      expect(await reassign(tx, id, bo, ada)).toBe(true);
      expect(await getThread(tx, id, bo)).toMatchObject({ assignedTo: bo, readAt: null });
      expect(await openThread(tx, id, ada)).toBe(false);
      expect(await openThread(tx, id, bo)).toBe(true);
      expect((await getThread(tx, id, bo))!.readAt).not.toBeNull();

      await saveReplyDraft(tx, id, bo, { body: "Half", bodyRich: null });
      await saveReplyDraft(tx, id, bo, { body: "Half done", bodyRich: plainToRichText("Half done") });
      expect(await getReplyDraft(tx, id, bo)).toMatchObject({ body: "Half done", bodyRich: plainToRichText("Half done") });
      await recordReply(tx, id, bo, { toEmail: "ada@example.org", body: "Yes!", bodyRich: null });
      expect(await getReplyDraft(tx, id, bo)).toBeNull();
      expect(await getThread(tx, id, bo)).toMatchObject({ repliedByName: "Bo" });
      expect((await listThreads(tx, { viewer: bo, folder: "sent", all: true })).map((t) => t.id)).toContain(id);

      await setReplied(tx, id, bo, false);
      expect((await getThread(tx, id, bo))!.repliedAt).toBeNull();
      await markUnread(tx, id);
      expect((await getThread(tx, id, bo))!.readAt).toBeNull();

      // A reply draft or ticking Replied takes an email nobody owns.
      const second = (await createContactThread(tx, contact("tickets"), null)).id;
      await saveReplyDraft(tx, second, ada, { body: "Draft", bodyRich: null });
      expect(await getThread(tx, second, ada)).toMatchObject({ assignedTo: ada });
      const third = (await createContactThread(tx, contact("tickets"), null)).id;
      await setReplied(tx, third, bo, true);
      expect(await getThread(tx, third, bo)).toMatchObject({ assignedTo: bo });

      await setStar(tx, id, ada, true);
      await setStar(tx, id, ada, true);
      expect((await listThreads(tx, { viewer: ada, folder: "starred", all: true })).map((t) => t.id)).toEqual([id]);
      expect(await listThreads(tx, { viewer: bo, folder: "starred", all: true })).toEqual([]);

      await deleteThread(tx, id, ada);
      expect((await listThreads(tx, { viewer: ada, folder: "inbox", all: true })).map((t) => t.id)).not.toContain(id);
      expect((await listThreads(tx, { viewer: ada, folder: "deleted", all: true })).map((t) => t.id)).toContain(id);
      await restoreThread(tx, id);
      expect((await listThreads(tx, { viewer: ada, folder: "inbox", all: true })).map((t) => t.id)).toContain(id);

      await deleteThread(tx, id, ada);
      await tx`update public.inbox_threads set deleted_at = now() - interval '31 days' where id = ${id}`;
      expect(await purgeDeletedThreads(tx)).toBeGreaterThanOrEqual(1);
      expect(await getThread(tx, id, ada)).toBeNull();
    });
  });

  test("files replies by token, once each, and counts a Gmail reply from team@ as answered", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.inbox_topic_watchers`;
      const ada = await account(tx, "Ada");
      const sent = await createComposedThread(tx, ada, { to: "bo@example.org", subject: "Hello", topic: "other", body: "Hi Bo", bodyRich: plainToRichText("Hi Bo") });
      expect((await listThreads(tx, { viewer: ada, folder: "inbox", all: true })).map((t) => t.id)).not.toContain(sent.id);

      const reply = parseInbound({ MessageID: "pm-1", FromFull: { Email: "bo@example.org", Name: "Bo" }, Subject: "Re: Hello", TextBody: "Hi back", MailboxHash: sent.replyToken })!;
      expect(await receiveInbound(tx, reply)).toEqual({ threadId: sent.id, added: true });
      expect(await receiveInbound(tx, reply)).toEqual({ threadId: sent.id, added: false });
      expect(await getThread(tx, sent.id, ada)).toMatchObject({ readAt: null, repliedAt: null });
      expect((await listThreads(tx, { viewer: ada, folder: "inbox", all: true })).map((t) => t.id)).toContain(sent.id);

      const gmail = parseInbound({ MessageID: "pm-2", From: "team@limicon.org", TextBody: "From Gmail", MailboxHash: sent.replyToken, Headers: [{ Name: "X-Spam-Tests", Value: "DKIM_SIGNED,DKIM_VALID,DKIM_VALID_AU" }] })!;
      await receiveInbound(tx, gmail);
      const messages = await listMessages(tx, sent.id);
      expect(messages[0]!.bodyRich).toEqual(plainToRichText("Hi Bo"));
      expect(messages[1]!.bodyRich).toBeNull();
      expect(messages.map((m) => [m.direction, m.toEmail])).toEqual([["out", "bo@example.org"], ["in", "team@limicon.org"], ["out", "bo@example.org"]]);
      expect((await getThread(tx, sent.id, ada))!.repliedAt).not.toBeNull();

      const fresh = await receiveInbound(tx, parseInbound({ MessageID: "pm-3", From: "cy@example.org", Subject: "New", TextBody: "Hello" })!);
      expect(fresh.threadId).not.toBe(sent.id);
      expect(await getThread(tx, fresh.threadId, ada)).toMatchObject({ topic: "other", subject: "New", correspondentEmail: "cy@example.org" });
    });
  });

  test("keeps drafts per admin and takes back unseen forwards", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.inbox_topic_watchers`;
      const ada = await account(tx, "Ada");
      const bo = await account(tx, "Bo");
      const draft = await saveComposeDraft(tx, ada, null, { to: "", subject: "Idea", topic: "other", body: "", bodyRich: null });
      expect(await saveComposeDraft(tx, ada, draft, { to: "x@example.org", subject: "Idea 2", topic: "tech", body: "b", bodyRich: null })).toBe(draft);
      expect(await saveComposeDraft(tx, bo, draft, { to: "", subject: "Not Ada's", topic: "other", body: "", bodyRich: null })).not.toBe(draft);
      expect((await listDrafts(tx, ada)).map((d) => d.subject)).toEqual(["Idea 2"]);

      const id = (await createContactThread(tx, contact("tech"), null)).id;
      await recordForward(tx, id, ada, { profileId: bo }, "Yours?");
      await recordForward(tx, id, ada, { email: "help@example.org" }, "");
      const [toEmail, toBo] = await listForwards(tx, id);
      expect(toEmail).toMatchObject({ toEmail: "help@example.org", seenAt: expect.any(Date) });
      expect(toBo).toMatchObject({ toName: "Bo", forwardedByName: "Ada", note: "Yours?", seenAt: null });
      expect((await listThreads(tx, { viewer: bo, folder: "inbox", all: false })).find((t) => t.id === id)?.forwardedBy).toBe("Ada");

      expect(await takeBackForward(tx, toBo!.id, bo)).toBe("not-found");
      expect(await takeBackForward(tx, toEmail!.id, ada)).toBe("seen");
      expect(await takeBackForward(tx, toBo!.id, ada)).toBe("taken-back");
      expect((await listThreads(tx, { viewer: bo, folder: "inbox", all: true })).find((t) => t.id === id)?.forwardedBy).toBeNull();

      await recordForward(tx, id, ada, { profileId: bo }, "Again");
      await openThread(tx, id, bo);
      const [again] = await listForwards(tx, id);
      expect(again!.seenAt).not.toBeNull();
      expect(await takeBackForward(tx, again!.id, ada)).toBe("seen");
    });
  });

  test("an email under Admin shows to every admin and to nobody else, however they reach for it", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.inbox_threads`;
      await tx`delete from public.inbox_topic_watchers`;
      const ada = await account(tx, "Ada");
      const bo = await account(tx, "Bo");
      const cy = await account(tx, "Cy");
      await setUserRoles(tx, ada, ["full"], ada);
      await setUserRoles(tx, bo, ["full"], ada);
      await tx`insert into public.admin_roles (key, name, privileges) values ('mail_test', 'Mail test', '{inbox}')`;
      await setUserRoles(tx, cy, ["mail_test"], ada);
      // Bo watches another subject, which doesn't keep Admin emails from him.
      await saveTopicWatchers(tx, [{ topic: "tech", profileId: bo }, { topic: "tech", profileId: cy }]);
      const { id, replyToken } = await createComposedThread(tx, ada, { to: "bo@example.org", subject: "Budget", topic: "admin", body: "Private", bodyRich: null });

      const list = async (viewer: string, folder: "inbox" | "sent" | "starred" | "deleted", all: boolean) =>
        (await listThreads(tx, { viewer, folder, all })).map((t) => t.id);
      expect(await list(ada, "inbox", false)).toEqual([id]);
      expect(await list(bo, "inbox", false)).toEqual([id]);
      expect(await getThread(tx, id, bo)).toMatchObject({ subject: "Budget" });

      // Even handed to Cy, forwarded and starred, as it might be from when Cy was an admin.
      await recordForward(tx, id, ada, { profileId: cy }, "");
      await setStar(tx, id, cy, true);
      await saveReplyDraft(tx, id, cy, { body: "Hm", bodyRich: null });
      await receiveInbound(tx, parseInbound({ MessageID: "pm-admin", From: "bo@example.org", TextBody: "Yes", MailboxHash: replyToken })!);
      expect(await countUnread(tx, bo)).toBe(1);
      await tx`update public.inbox_threads set assigned_to = ${cy}, read_at = null where id = ${id}`;
      for (const folder of ["inbox", "sent", "starred"] as const) expect(await list(cy, folder, true)).toEqual([]);
      expect(await listThreads(tx, { viewer: cy, folder: "inbox", all: true, search: "Budget" })).toEqual([]);
      expect(await countUnread(tx, cy)).toBe(0);
      expect(await getThread(tx, id, cy)).toBeNull();
      expect(await canSeeThread(tx, id, cy)).toBe(false);
      expect(await canSeeThread(tx, id, bo)).toBe(true);
      expect(await listDrafts(tx, cy)).toEqual([]);
      await deleteThread(tx, id, ada);
      expect(await list(cy, "deleted", true)).toEqual([]);

      // Nobody but admins is offered to forward or hand it to, and its task doesn't name it.
      const offered = (await listInboxAdmins(tx, "admin")).map((a) => a.id);
      expect(offered).toEqual(expect.arrayContaining([ada, bo]));
      expect(offered).not.toContain(cy);
      const task = (await flagEmail(tx, id, ada))!;
      await tx`insert into public.admin_task_people (task_id, profile_id) values (${task}, ${cy})`;
      expect(await getTask(tx, task, { id: ada, isAdmin: true, canInbox: true })).toMatchObject({ threadId: id, emailSubject: "Budget" });
      expect(await getTask(tx, task, { id: cy, isAdmin: false, canInbox: true })).toMatchObject({ threadId: null, emailSubject: null });
    });
  });

  test("a watcher who can no longer open the inbox isn't given new emails, and leaves the other watcher as the only one", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.inbox_topic_watchers where topic in ('tech', 'tickets', 'other')`;
      const [ada, bo, cy] = [await account(tx, "Ada"), await account(tx, "Bo"), await account(tx, "Cy")];
      const role = `mail_${crypto.randomUUID().slice(0, 8)}`;
      await tx`insert into public.admin_roles (key, name, privileges) values (${role}, ${role}, '{inbox}')`;
      for (const who of [ada, bo, cy]) await setUserRoles(tx, who, [role], ada);
      await tx`insert into public.inbox_topic_watchers (topic, profile_id) values ('tech', ${bo}), ('tickets', ${bo}), ('tickets', ${cy}), ('other', ${cy})`;
      const owner = async (id: string) => (await getThread(tx, id, ada))!.assignedTo;
      expect(await owner((await createContactThread(tx, contact("tech"), null)).id)).toBe(bo);
      expect(await owner((await createContactThread(tx, contact("tickets"), null)).id)).toBeNull();

      // Bo loses the role, and Cy's account is deactivated.
      expect(await setUserRoles(tx, bo, [], ada, "Stepped down")).toEqual({ ok: true });
      expect(await owner((await createContactThread(tx, contact("tech"), null)).id)).toBeNull();
      expect(await owner((await createContactThread(tx, contact("tickets"), null)).id)).toBe(cy);
      await tx`update public.profiles set deactivated_at = now() where id = ${cy}`;
      const mail = parseInbound({ MessageID: `pm-${crypto.randomUUID()}`, From: "dee@example.org", TextBody: "Hello" })!;
      expect(await owner((await receiveInbound(tx, mail)).threadId)).toBeNull();
    });
  });

  test("suggests active members and mailing list addresses, an address once", async () => {
    await inRolledBackTransaction(async (tx) => {
      const tag = crypto.randomUUID().slice(0, 8);
      const [zed] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${`zed-${tag}@example.org`}, 'authenticated', 'authenticated') returning id`;
      await tx`update public.profiles set first_name = 'Zed', last_name = ${`Quill${tag}`} where id = ${zed!.id}`;
      const [gone] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${`gone-${tag}@example.org`}, 'authenticated', 'authenticated') returning id`;
      await tx`update public.profiles set first_name = ${`Quill${tag}`}, deactivated_at = now() where id = ${gone!.id}`;
      await tx`insert into public.contacts (email, name, source) values
        (${`zed-${tag}@example.org`}, 'Zed again', 'admin'), (${`list-${tag}@example.org`}, ${`Quill${tag} Fan`}, 'signup')`;

      expect(await searchRecipients(tx, `quill${tag}`)).toEqual([
        { name: `Zed Quill${tag}`, email: `zed-${tag}@example.org`, source: "member" },
        { name: `Quill${tag} Fan`, email: `list-${tag}@example.org`, source: "mailing-list" },
      ]);
      expect(await searchRecipients(tx, `list-${tag}`)).toEqual([{ name: `Quill${tag} Fan`, email: `list-${tag}@example.org`, source: "mailing-list" }]);
      expect(await searchRecipients(tx, "  ")).toEqual([]);
      expect(await searchRecipients(tx, "%")).not.toContainEqual(expect.objectContaining({ email: `gone-${tag}@example.org` }));
    });
  });
});
