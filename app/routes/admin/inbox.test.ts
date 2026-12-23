import { describe, expect, test } from "vitest";

import { createComposedThread, createContactThread, recordForward, saveComposeDraft, saveReplyDraft } from "../../lib/inbox.server";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

type Subject = "tech" | "tickets";

/** An email from the contact form that nobody owns, whoever watches its subject in the local database. */
async function email(app: TestApp, { subject = "tech" as Subject, name = "Vera Visitor", message = "Can you help?" } = {}) {
  const { id } = await createContactThread(app.db, { name, email: "vera@example.org", subject, message }, null);
  await app.db`update public.inbox_threads set assigned_to = null, assigned_at = null where id = ${id}`;
  return id;
}

/** An email filed under Admin, written by `from`. */
async function adminOnly(app: TestApp, from: Person, subject = "Budget") {
  return (await createComposedThread(app.db, from.id, { to: "bank@example.org", subject, topic: "admin", body: "Private numbers", bodyRich: null })).id;
}

const row = async (app: TestApp, id: string) => (await app.db`select * from public.inbox_threads where id = ${id}`)[0]!;

/** Whether `who` finds the email in a list. */
const lists = async (app: TestApp, who: Person, id: string, query = "") =>
  ((await app.as(who).get(`/admin/inbox${query}`)).data("routes/admin/inbox").threads as { id: string }[]).some((t) => t.id === id);

describe("whose inbox an email shows in", () => {
  test("nobody's email shows to those watching its subject, or watching nothing; View all shows it to everyone", () => inApp(async (app) => {
    const [watcher, elsewhere, newcomer] = [await app.helper(["inbox"]), await app.helper(["inbox"]), await app.helper(["inbox"])];
    await app.db`insert into public.inbox_topic_watchers (topic, profile_id) values ('tech', ${watcher.id}), ('tickets', ${elsewhere.id})`;
    const id = await email(app);

    expect([await lists(app, watcher, id), await lists(app, elsewhere, id), await lists(app, newcomer, id)]).toEqual([true, false, true]);
    expect(await lists(app, elsewhere, id, "?all=1")).toBe(true);
  }));

  test("someone's email leaves everyone else's inbox but those it was forwarded to", () => inApp(async (app) => {
    const [owner, friend, other] = [await app.helper(["inbox"], { first: "Olive" }), await app.helper(["inbox"]), await app.helper(["inbox"])];
    const id = await email(app);
    expect((await app.as(owner).post("/admin/inbox?index", { intent: "claim", threadId: id })).actionData).toEqual({ ok: true });
    await recordForward(app.db, id, owner.id, { profileId: friend.id }, "Have a look");

    expect([await lists(app, owner, id), await lists(app, friend, id), await lists(app, other, id)]).toEqual([true, true, false]);
    expect((await app.as(friend).get("/admin/inbox")).text).toContain("Olive Example");
  }));

  test("search finds words in the message, and takes % and _ as they're typed", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const id = await email(app, { message: "The 50%_off code fails" });
    const found = (q: string) => lists(app, helper, id, `?all=1&q=${encodeURIComponent(q)}`);
    expect([await found("50%_OFF"), await found("50__off"), await found("5%off")]).toEqual([true, false, false]);
  }));
});

describe("an email under Admin", () => {
  test("is in no list, count or search for someone with only the inbox", () => inApp(async (app) => {
    const [admin, colleague, helper] = [await app.admin(), await app.admin(), await app.helper(["inbox"])];
    const id = await adminOnly(app, admin);
    await app.db`update public.inbox_threads set replied_at = null, read_at = null where id = ${id}`;

    for (const query of ["", "?all=1", "?folder=sent", "?all=1&q=Budget"]) {
      expect([query, await lists(app, colleague, id, query)]).toEqual([query, true]);
      const page = await app.as(helper).get(`/admin/inbox${query}`);
      expect(page.data("routes/admin/inbox").threads.some((t: { id: string }) => t.id === id)).toBe(false);
      expect(page.text).not.toContain("Private numbers");
    }
  }));

  test("can't be changed from the list by someone with only the inbox, even one they own", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["inbox"])];
    const id = await adminOnly(app, admin);
    // As when it was theirs and they stopped being an admin.
    await app.db`update public.inbox_threads set assigned_to = ${helper.id} where id = ${id}`;
    const before = await row(app, id);
    for (const intent of ["star", "flag", "replied", "unread", "read", "claim", "delete", "restore"]) {
      expect([intent, (await app.as(helper).post("/admin/inbox?index", { intent, threadId: id, on: 1 })).status]).toEqual([intent, 404]);
    }
    expect(await row(app, id)).toEqual(before);
    expect(await app.db`select 1 from public.admin_tasks where thread_id = ${id}`).toHaveLength(0);
    expect(await app.db`select 1 from public.inbox_stars where thread_id = ${id}`).toHaveLength(0);
  }));

  test("keeps a former admin's reply draft out of both their Drafts and its count", () => inApp(async (app) => {
    const [admin, former] = [await app.admin(), await app.helper(["inbox"])];
    const id = await adminOnly(app, admin);
    await saveReplyDraft(app.db, id, former.id, { body: "Half a thought", bodyRich: null });
    await saveComposeDraft(app.db, former.id, null, { to: "", subject: "Mine", topic: "other", body: "", bodyRich: null });

    const page = await app.as(former).get("/admin/inbox?folder=drafts");
    expect(page.data("routes/admin/inbox").drafts.map((d: { subject: string }) => d.subject)).toEqual(["Mine"]);
    expect(page.data("routes/admin/inbox-layout").drafts).toBe(1);
  }));
});

describe("changing an email from the list", () => {
  test("ticking Replied takes one nobody owns; unticking leaves it read", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const id = await email(app);
    await app.as(helper).post("/admin/inbox?index", { intent: "replied", threadId: id, on: 1 });
    expect(await row(app, id)).toMatchObject({ assigned_to: helper.id, replied_by: helper.id, replied_at: expect.any(Date) });
    await app.as(helper).post("/admin/inbox?index", { intent: "replied", threadId: id, on: 0 });
    expect(await row(app, id)).toMatchObject({ assigned_to: helper.id, replied_at: null, read_at: expect.any(Date) });
  }));

  test("only its owner marks one read, and nobody takes it from them", () => inApp(async (app) => {
    const [owner, other] = [await app.helper(["inbox"]), await app.helper(["inbox"])];
    const id = await email(app);
    await app.db`update public.inbox_threads set assigned_to = ${owner.id} where id = ${id}`;
    await app.as(other).post("/admin/inbox?index", { intent: "read", threadId: id });
    await app.as(other).post("/admin/inbox?index", { intent: "claim", threadId: id });
    expect(await row(app, id)).toMatchObject({ assigned_to: owner.id, read_at: null });
    await app.as(owner).post("/admin/inbox?index", { intent: "read", threadId: id });
    expect(await row(app, id)).toMatchObject({ read_by: owner.id, read_at: expect.any(Date) });
    await app.as(owner).post("/admin/inbox?index", { intent: "unread", threadId: id });
    expect(await row(app, id)).toMatchObject({ assigned_to: owner.id, read_at: null, read_by: null });
  }));

  test("a star is each person's own", () => inApp(async (app) => {
    const [one, two] = [await app.helper(["inbox"]), await app.helper(["inbox"])];
    const id = await email(app);
    await app.as(one).post("/admin/inbox?index", { intent: "star", threadId: id, on: 1 });
    expect([await lists(app, one, id, "?folder=starred"), await lists(app, two, id, "?folder=starred")]).toEqual([true, false]);
    await app.as(one).post("/admin/inbox?index", { intent: "star", threadId: id, on: 0 });
    expect(await lists(app, one, id, "?folder=starred")).toBe(false);
  }));

  test("a flag puts a task on the flagger's list, which only they or an admin can take off", () => inApp(async (app) => {
    const [flagger, other] = [await app.helper(["inbox"]), await app.helper(["inbox"])];
    const id = await email(app, { name: "Wen" });
    const flag = async () => (await app.as(other).get("/admin/inbox?all=1")).data("routes/admin/inbox").threads.find((t: { id: string }) => t.id === id).flag;
    await app.as(flagger).post("/admin/inbox?index", { intent: "flag", threadId: id, on: 1 });
    expect((await app.as(flagger).get("/admin/tasks")).text).toContain("Email from Wen");
    expect(await flag()).toMatchObject({ open: true });

    await app.as(other).post("/admin/inbox?index", { intent: "flag", threadId: id, on: 0 });
    expect(await flag()).toMatchObject({ open: true });
    await app.as(flagger).post("/admin/inbox?index", { intent: "flag", threadId: id, on: 0 });
    expect(await flag()).toBeNull();
  }));

  test("a deleted email moves to Deleted, saying who deleted it, and Restore brings it back", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const id = await email(app);
    await app.as(helper).post("/admin/inbox?index", { intent: "delete", threadId: id });
    expect(await row(app, id)).toMatchObject({ deleted_by: helper.id });
    expect([await lists(app, helper, id, "?all=1"), await lists(app, helper, id, "?folder=deleted")]).toEqual([false, true]);
    await app.as(helper).post("/admin/inbox?index", { intent: "restore", threadId: id });
    expect([await lists(app, helper, id, "?all=1"), await lists(app, helper, id, "?folder=deleted")]).toEqual([true, false]);
  }));

  test("Empty Deleted erases what the person was shown: not newer ones, kept emails or Admin ones they can't see", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["inbox"])];
    const [shown, later, kept, hidden] = [await email(app), await email(app), await email(app), await adminOnly(app, admin)];
    await app.db`update public.inbox_threads set deleted_at = '2026-12-20T10:00:00.123456Z' where id in (${shown}, ${hidden})`;
    await app.db`update public.inbox_threads set deleted_at = '2026-12-20T10:00:01Z' where id = ${later}`;
    const left = async () => (await app.db`select id from public.inbox_threads where id in (${shown}, ${later}, ${kept}, ${hidden})`).map((r) => r.id).sort();
    const empty = (who: Person, upTo: string) => app.as(who).post("/admin/inbox?index&folder=deleted", { intent: "empty", upTo });

    expect((await app.as(helper).get("/admin/inbox?folder=deleted")).text).toContain("Empty Deleted");
    expect((await app.as(helper).get("/admin/inbox?folder=deleted&q=help")).text).not.toContain("Empty Deleted");
    expect((await empty(helper, "soon")).status).toBe(400);
    expect(await left()).toEqual([shown, later, kept, hidden].sort());

    await empty(helper, "2026-12-20T10:00:00.123Z");
    expect(await left()).toEqual([later, kept, hidden].sort());
    expect(await app.db`select 1 from public.inbox_messages where thread_id = ${shown}`).toHaveLength(0);
    await empty(admin, "2026-12-20T10:00:01.000Z");
    expect(await left()).toEqual([kept]);
  }));

  test("an unknown email or action is refused", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const id = await email(app);
    const status = async (fields: Record<string, string>) => (await app.as(helper).post("/admin/inbox?index", fields)).status;
    expect(await status({ intent: "star", threadId: "7" })).toBe(400);
    expect(await status({ intent: "star", threadId: crypto.randomUUID() })).toBe(404);
    expect(await status({ intent: "burn", threadId: id })).toBe(400);
  }));
});
