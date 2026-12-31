import { describe, expect, test } from "vitest";

import { createComposedThread } from "../../lib/inbox.server";
import { flagEmail, listEmailFlags } from "../../lib/tasks.server";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const titles = (tasks: { title: string }[]) => tasks.map((t) => t.title);

/** Someone's own list, or with `?all=1` every task an admin asks for. */
const list = async (app: TestApp, who: Person, query = "") => (await app.as(who).get(`/admin/tasks${query}`)).data("routes/admin/tasks");

/** Adds a task through the form, and gives its id. */
async function add(app: TestApp, who: Person, fields: Record<string, string | string[]>) {
  const title = `Task ${crypto.randomUUID().slice(0, 8)}`;
  expect((await app.as(who).post("/admin/tasks/new", { title, ...fields })).location).toBe("/admin/tasks");
  const [row] = await app.db<{ id: string }[]>`select id from public.admin_tasks where title = ${title}`;
  return { id: row!.id, title, path: `/admin/tasks/${row!.id}` };
}

const page = async (app: TestApp, who: Person, path: string) => (await app.as(who).get(path)).data("routes/admin/tasks-task");

describe("adding a task", () => {
  test("puts it on each responsible person's list, or the writer's own when nobody's chosen", () => inApp(async (app) => {
    const [writer, ada, bo] = [await app.helper(["website"]), await app.helper(["website"]), await app.helper(["website"])];
    const shared = await add(app, writer, { person: [ada.id, bo.id], dueOn: "2030-02-28", comment: "Please" });
    const own = await add(app, writer, {});
    expect([titles((await list(app, ada)).open), titles((await list(app, bo)).open), titles((await list(app, writer)).open)]).toEqual([[shared.title], [shared.title], [own.title]]);
    expect(await page(app, ada, shared.path)).toMatchObject({ task: { dueOn: "2030-02-28" }, comments: [{ body: "Please", authorName: "Helper Example" }] });
  }));

  test("keeps its subject until it's changed or taken off", () => inApp(async (app) => {
    const writer = await app.helper(["website"]);
    const task = await add(app, writer, { topic: "hosting" });
    const subject = async () => (await list(app, writer)).open[0].topic;
    const update = (fields: Record<string, string>) => app.as(writer).post(task.path, { intent: "update", taskId: task.id, title: task.title, ...fields });
    expect(await subject()).toBe("hosting");
    await update({});
    expect(await subject()).toBe("hosting");
    await update({ topic: "tech" });
    expect(await subject()).toBe("tech");
    await update({ topic: "" });
    expect(await subject()).toBeNull();
  }));

  test("says everything that's wrong at once, and adds nothing", () => inApp(async (app) => {
    const writer = await app.helper(["website"]);
    const wrong = await app.as(writer).post("/admin/tasks/new", { title: " ", dueOn: "2030-02-30", comment: "x".repeat(10_000) });
    expect(wrong.status).toBe(400);
    expect(Object.keys(wrong.actionData.errors).sort()).toEqual(["comment", "dueOn", "title"]);
    expect((await list(app, writer)).open).toEqual([]);
  }));

  test("people without a role can't be made responsible or tagged", () => inApp(async (app) => {
    const [writer, member] = [await app.helper(["website"]), await app.member({ first: "Mel" })];
    const { path } = await add(app, writer, { person: member.id, comment: "@Mel Example look", mention: member.id });
    const shown = await page(app, writer, path);
    expect(shown.task.people.map((p: { id: string }) => p.id)).toEqual([writer.id]);
    expect(shown.comments[0].mentions).toEqual([]);
  }));
});

describe("who can see and change a task", () => {
  test("someone it isn't for gets a missing page, and every change they post is refused", () => inApp(async (app) => {
    const [owner, other] = [await app.helper(["website"]), await app.helper(["website"])];
    const task = await add(app, owner, {});
    expect((await app.as(other).get(task.path)).status).toBe(404);
    expect((await app.as(owner).get("/admin/tasks/nope")).status).toBe(404);
    for (const fields of [{ intent: "complete" }, { intent: "status", status: "in_progress" }, { intent: "comment", body: "Hi" }, { intent: "update", title: "Theirs" }, { intent: "delete" }]) {
      for (const path of ["/admin/tasks", task.path]) {
        const refused = await app.as(other).post(path, { taskId: task.id, ...fields });
        expect(refused.status).toBe(400);
        expect(refused.actionData).toMatchObject({ ok: false, intent: fields.intent, problem: expect.stringContaining("isn't yours to change") });
      }
    }
    expect(await page(app, owner, task.path)).toMatchObject({ task: { title: task.title, inProgress: false, completedAt: null }, comments: [] });
  }));

  test("someone tagged can read and answer, and nothing else", () => inApp(async (app) => {
    const [owner, tagged] = [await app.helper(["website"]), await app.helper(["website"], { first: "Tia" })];
    const task = await add(app, owner, {});
    const post = (who: Person, fields: Record<string, string>) => app.as(who).post(task.path, { taskId: task.id, ...fields });
    await post(owner, { intent: "comment", body: "@Tia Example thoughts?", mention: tagged.id });

    const theirs = await list(app, tagged);
    expect([titles(theirs.open), theirs.taggedThreads.map((c: { taskId: string }) => c.taskId)]).toEqual([[], [task.id]]);
    expect((await page(app, tagged, task.path)).task.canWork).toBe(false);
    expect((await post(tagged, { intent: "comment", body: "Looks good" })).actionData).toEqual({ ok: true, intent: "comment" });
    expect((await post(tagged, { intent: "complete" })).actionData.ok).toBe(false);
    expect((await post(tagged, { intent: "delete" })).actionData.ok).toBe(false);
  }));

  test("an admin sees and changes every task; for anyone else View all shows only their own", () => inApp(async (app) => {
    const [owner, other, admin] = [await app.helper(["website"]), await app.helper(["website"]), await app.admin()];
    const task = await add(app, owner, {});
    expect(titles((await list(app, admin)).open)).not.toContain(task.title);
    expect(titles((await list(app, admin, "?all=1")).open)).toContain(task.title);
    expect(await list(app, other, "?all=1")).toMatchObject({ all: false, open: [] });
    expect((await app.as(admin).post("/admin/tasks", { intent: "status", taskId: task.id, status: "in_progress" })).actionData).toEqual({ ok: true, intent: "status" });
    expect((await list(app, owner)).open[0].inProgress).toBe(true);
  }));

  test("a task made from an Admin email names the email only to admins", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["inbox"])];
    const { id: threadId } = await createComposedThread(app.db, admin.id, { to: "bank@example.org", subject: "Secret budget", topic: "admin", body: "x", bodyRich: null });
    const taskId = (await flagEmail(app.db, threadId, admin.id))!;
    await app.db`insert into public.admin_task_people (task_id, profile_id) values (${taskId}, ${helper.id})`;
    expect((await app.as(admin).get(`/admin/tasks/${taskId}`)).html).toContain("Secret budget");
    for (const path of ["/admin/tasks", `/admin/tasks/${taskId}`]) {
      const shown = await app.as(helper).get(path);
      expect(shown.status).toBe(200);
      expect(shown.html).not.toContain("Secret budget");
      expect(shown.html).not.toContain(threadId);
    }
  }));
});

describe("changing a task", () => {
  test("completing it moves it for everyone on it, with the note, once; choosing Open brings it back", () => inApp(async (app) => {
    const [ada, bo] = [await app.helper(["website"], { first: "Ada" }), await app.helper(["website"])];
    const task = await add(app, ada, { person: [ada.id, bo.id] });
    const post = (who: Person, fields: Record<string, string>) => app.as(who).post("/admin/tasks", { taskId: task.id, ...fields });
    expect((await post(ada, { intent: "complete", note: "Done at last" })).actionData).toEqual({ ok: true, intent: "complete" });
    const after = await list(app, bo);
    expect([titles(after.open), titles(after.completed), after.completed[0].completedByName]).toEqual([[], [task.title], "Ada Example"]);
    expect((await page(app, bo, task.path)).comments).toEqual([expect.objectContaining({ body: "Done at last", onCompleting: true })]);
    expect((await post(bo, { intent: "complete" })).actionData.ok).toBe(false);

    await post(bo, { intent: "status", status: "open" });
    expect(titles((await list(app, ada)).open)).toEqual([task.title]);
  }));

  test("editing changes its name, date and people", () => inApp(async (app) => {
    const [ada, bo] = [await app.helper(["website"]), await app.helper(["website"])];
    const task = await add(app, ada, { dueOn: "2030-01-01" });
    const update = (fields: Record<string, string>) => app.as(ada).post(task.path, { intent: "update", taskId: task.id, ...fields });
    expect((await update({ title: "", person: ada.id })).actionData).toEqual({ ok: false, intent: "update", errors: { title: "Give the task a name." } });
    expect((await update({ title: "Handed over", person: bo.id })).actionData).toEqual({ ok: true, intent: "update" });
    expect(titles((await list(app, ada)).open)).toEqual([]);
    expect((await list(app, bo)).open).toEqual([expect.objectContaining({ title: "Handed over", dueOn: null })]);
  }));

  test("deleting it takes it, its comments and an email's flag away for everyone on it", () => inApp(async (app) => {
    const [ada, bo, admin] = [await app.helper(["inbox"]), await app.helper(["website"]), await app.admin()];
    const task = await add(app, ada, { person: [ada.id, bo.id], comment: "Soon" });
    const gone = await app.as(bo).post(task.path, { intent: "delete", taskId: task.id });
    expect(gone.location).toBe("/admin/tasks");
    expect((await app.as(ada).get(task.path)).status).toBe(404);
    expect(titles((await list(app, ada)).open)).toEqual([]);
    expect(await app.db`select 1 from public.admin_task_comments where task_id = ${task.id}`).toHaveLength(0);

    const { id: threadId } = await createComposedThread(app.db, ada.id, { to: "a@example.org", subject: "Hello", topic: "tech", body: "x", bodyRich: null });
    const flagged = (await flagEmail(app.db, threadId, ada.id))!;
    await app.as(ada).post("/admin/tasks", { intent: "complete", taskId: flagged });
    expect((await app.as(admin).post(`/admin/tasks/${flagged}`, { intent: "delete", taskId: flagged })).location).toBe("/admin/tasks");
    expect(await listEmailFlags(app.db, [threadId])).toEqual({});
    expect(await app.db`select 1 from public.inbox_threads where id = ${threadId}`).toHaveLength(1);
  }));

  test("a post that names no task, status or known action says so", () => inApp(async (app) => {
    const ada = await app.helper(["website"]);
    const { id: taskId } = await add(app, ada, {});
    const problem = async (fields: Record<string, string>) => (await app.as(ada).post("/admin/tasks", fields)).actionData.problem;
    expect(await problem({ intent: "complete", taskId: "3" })).toBe("Unknown task.");
    expect(await problem({ intent: "status", taskId, status: "done" })).toBe("Unknown status.");
    expect(await problem({ intent: "comment", taskId, body: "  " })).toBe("Write a comment first.");
    expect(await problem({ intent: "edit-comment", taskId, commentId: "3", body: "Hi" })).toBe("Unknown comment.");
    expect(await problem({ intent: "delete-comment", taskId })).toBe("Unknown comment.");
    expect(await problem({ intent: "burn", taskId })).toBe("Unknown action.");
  }));
});

describe("replying to a comment", () => {
  test("joins its thread, tags its writer, and works from the list, where the conversation shows whole", () => inApp(async (app) => {
    const [ada, tia] = [await app.helper(["website"], { first: "Ada" }), await app.helper(["website"], { first: "Tia" })];
    const task = await add(app, ada, { comment: "@Tia Example look", mention: tia.id });
    const reply = async (who: Person, parentId: string, body: string, mention: string) =>
      (await app.as(who).post("/admin/tasks", { intent: "comment", taskId: task.id, parentId, body, mention })).actionData;
    const [first] = (await page(app, ada, task.path)).comments;

    expect(await reply(tia, first.id, "@Ada Example done", ada.id)).toEqual({ ok: true, intent: "comment" });
    const [thread] = (await list(app, ada)).taggedThreads;
    expect(thread).toMatchObject({ id: first.id, taskId: task.id, taskTitle: task.title, replies: [{ body: "@Ada Example done", mentions: [{ id: ada.id }] }] });

    // An answer to the reply sits beside it, under the first comment.
    await reply(ada, thread.replies[0].id, "@Tia Example thanks", tia.id);
    const [theirs, ...more] = (await list(app, tia)).taggedThreads;
    expect(more).toEqual([]);
    expect(theirs.replies.map((r: { body: string; parentId: string }) => [r.body, r.parentId])).toEqual([["@Ada Example done", first.id], ["@Tia Example thanks", first.id]]);

    await app.as(ada).post(task.path, { intent: "delete-comment", taskId: task.id, commentId: first.id });
    expect((await page(app, ada, task.path)).comments).toEqual([]);
    expect(await reply(tia, first.id, "Still there?", ada.id)).toMatchObject({ ok: false, problem: expect.stringContaining("your reply wasn't posted") });
  }));

  test("is refused on another task's comment, or for someone who can't open the task", () => inApp(async (app) => {
    const [ada, other] = [await app.helper(["website"]), await app.helper(["website"])];
    const [task, elsewhere] = [await add(app, ada, { comment: "Here" }), await add(app, other, {})];
    const [comment] = (await page(app, ada, task.path)).comments;
    const reply = async (taskId: string, parentId: string) => (await app.as(other).post("/admin/tasks", { intent: "comment", taskId, parentId, body: "Hi" })).actionData;
    expect((await reply(elsewhere.id, comment.id)).ok).toBe(false);
    expect((await reply(task.id, comment.id)).ok).toBe(false);
    expect((await reply(elsewhere.id, "3")).problem).toBe("Unknown comment.");
    expect((await page(app, ada, task.path)).comments).toHaveLength(1);
    expect((await page(app, other, elsewhere.path)).comments).toEqual([]);
  }));
});

describe("changing a comment", () => {
  test("its writer can edit it, which marks it edited and changes whom it tags, and delete it", () => inApp(async (app) => {
    const [ada, tia, uma] = [await app.helper(["website"]), await app.helper(["website"], { first: "Tia" }), await app.helper(["website"], { first: "Uma" })];
    for (const { id } of [tia, uma]) {
      await app.db`insert into public.admin_email_settings (profile_id, scheduled, alerts, time_zone) values (${id}, false, '{task_tagged}', 'UTC')
        on conflict (profile_id) do update set scheduled = false, alerts = '{task_tagged}'`;
    }
    const task = await add(app, ada, { comment: "@Tia Example look", mention: tia.id });
    const post = (fields: Record<string, string>) => app.as(ada).post(task.path, { taskId: task.id, ...fields });
    const [before] = (await page(app, ada, task.path)).comments;
    expect(before.editedAt).toBeNull();
    const told = async () => (await app.db<{ id: string }[]>`select profile_id as id from public.email_outbox where task_comment_id = ${before.id}`).map((r) => r.id);
    expect(await told()).toEqual([tia.id]);

    expect((await post({ intent: "edit-comment", commentId: before.id, body: " " })).actionData.problem).toBe("Write a comment first.");
    expect((await post({ intent: "edit-comment", commentId: before.id, body: "@Uma Example look", mention: uma.id })).actionData).toEqual({ ok: true, intent: "edit-comment" });
    const [after] = (await page(app, ada, task.path)).comments;
    expect(after).toMatchObject({ id: before.id, body: "@Uma Example look", mentions: [{ id: uma.id }] });
    expect(after.editedAt).not.toBeNull();
    expect([(await list(app, tia)).taggedThreads, (await list(app, uma)).taggedThreads.length]).toEqual([[], 1]);
    expect((await told()).sort()).toEqual([tia.id, uma.id].sort());
    // Fixing a word tells nobody again.
    await post({ intent: "edit-comment", commentId: before.id, body: "@Uma Example look!", mention: uma.id });
    expect(await told()).toHaveLength(2);

    expect((await post({ intent: "delete-comment", commentId: before.id })).actionData).toEqual({ ok: true, intent: "delete-comment" });
    expect((await page(app, ada, task.path)).comments).toEqual([]);
    expect((await post({ intent: "delete-comment", commentId: before.id })).actionData.ok).toBe(false);
  }));

  test("nobody else can, not even an admin or the person whose task it is", () => inApp(async (app) => {
    const [ada, bo, admin] = [await app.helper(["website"]), await app.helper(["website"]), await app.admin()];
    const task = await add(app, ada, { person: [ada.id, bo.id], comment: "Mine" });
    const [comment] = (await page(app, ada, task.path)).comments;
    for (const who of [bo, admin]) {
      for (const fields of [{ intent: "edit-comment", body: "Theirs" }, { intent: "delete-comment" }]) {
        const refused = await app.as(who).post(task.path, { taskId: task.id, commentId: comment.id, ...fields });
        expect(refused.status).toBe(400);
        expect(refused.actionData.problem).toContain("isn't yours to change");
      }
    }
    // Nor its writer, once the task is no longer theirs to open.
    await app.db`delete from public.admin_task_people where task_id = ${task.id} and profile_id = ${ada.id}`;
    expect((await app.as(ada).post("/admin/tasks", { intent: "delete-comment", taskId: task.id, commentId: comment.id })).actionData.ok).toBe(false);
    expect((await page(app, bo, task.path)).comments).toMatchObject([{ body: "Mine", editedAt: null }]);
  }));
});

describe("urgent tasks", () => {
  const urgent = async (app: TestApp, who: Person) => (await list(app, who)).urgent as { open: Urgent[]; done: Urgent[] };
  type Urgent = { key: string; title: string; to: string; addressAt?: string; detail: string | null; doneBy: string | null };
  const count = async (app: TestApp, who: Person) => (await app.as(who).get("/admin/policies")).data("routes/admin/layout").toAddress["/admin/tasks#urgent"] as number;

  async function incident(app: TestApp, hiddenFrom: Person[]) {
    const [row] = await app.db<{ id: string }[]>`
      insert into public.incident_reports
        (reporter_name, contact_by, occurred_on, occurred_zone, place, types, affected, affected_roles, others_roles, description, asked_to_stop, resolution_attempted, resolved, preferences, hidden_from)
      values ('Rae Porter', 'none', '2027-03-20', 'UTC', 'other', '{intimidation}', 'me', '{participant}', '{unsure}', 'Shouting', 'no', 'no', 'no', '{}', ${hiddenFrom.map((p) => p.id)}::uuid[])
      returning id
    `;
    return row!.id;
  }

  test("a co-creation request completes itself when an admin checks it off, with their name", () => inApp(async (app) => {
    const [boss, ada, helper] = [await app.admin({ first: "Boss" }), await app.member({ first: "Ada" }), await app.helper(["website"])];
    await app.as(ada).post("/members/co-creation", { body: "More dancing" });
    const [{ id }] = await app.db<[{ id: string }]>`select id from public.co_creation_submissions where profile_id = ${ada.id}`;
    const key = `request-${id}`;
    const before = await count(app, boss);
    expect((await urgent(app, boss)).open).toContainEqual(expect.objectContaining({ key, title: "Discuss Ada Example's co-creation request at the next co-creation meeting", to: `/admin/co-creation#suggestion-${id}` }));
    await app.as(boss).post("/admin/co-creation", { id, discussed: "yes" });
    const after = await urgent(app, boss);
    expect(after.open.map((task) => task.key)).not.toContain(key);
    expect(after.done).toContainEqual(expect.objectContaining({ key, doneBy: expect.stringContaining("Boss") }));
    expect(await count(app, boss)).toBe(before - 1);
    expect(await urgent(app, helper)).toBeNull();
  }));

  test("a reported post opens the post, or its report once the post is deleted", () => inApp(async (app) => {
    const [boss, ada, bo] = [await app.admin(), await app.member({ first: "Ada" }), await app.member({ first: "Bo" })];
    const [post] = await app.db<[{ id: string }]>`insert into public.community_posts (author_id, body) values (${bo.id}, 'Rude') returning id`;
    const [report] = await app.db<[{ id: string }]>`
      insert into public.community_reports (kind, post_id, body, written_at, subject_id, subject_name, reporter_id, reporter_name)
      values ('post', ${post.id}, 'Rude', now(), ${bo.id}, 'Bo Example', ${ada.id}, 'Ada Example') returning id`;
    const task = async () => (await urgent(app, boss)).open.find((t) => t.key === `report-${report.id}`);
    expect(await task()).toMatchObject({ title: "Address Bo Example's reported post", to: `/members/community?post=${post.id}`, addressAt: `/admin/reports#report-${report.id}` });
    await app.db`delete from public.community_posts where id = ${post.id}`;
    expect(await task()).toMatchObject({ to: `/admin/reports#report-${report.id}` });
  }));

  test("an admin's own reported post isn't among their urgent tasks, and only another admin can address it", () => inApp(async (app) => {
    const [boss, other] = [await app.admin({ first: "Boss" }), await app.admin()];
    const before = await count(app, boss);
    const [report] = await app.db<[{ id: string }]>`
      insert into public.community_reports (kind, body, written_at, subject_id, subject_name, reporter_name)
      values ('post', 'Rude', now(), ${boss.id}, 'Boss Example', 'Rae Porter') returning id`;
    const key = `report-${report.id}`;
    const listed = async (who: typeof boss) => (await urgent(app, who)).open.some((task) => task.key === key);
    expect([await listed(boss), await listed(other), await count(app, boss)]).toEqual([false, true, before]);
    const addressed = async () => (await app.db`select addressed_at from public.community_reports where id = ${report.id}`)[0]!.addressed_at !== null;
    const answer = { reportId: report.id, how: "Talked", addressed: true };
    await app.as(boss).post("/admin/reports", answer);
    expect(await addressed()).toBe(false);
    await app.as(other).post("/admin/reports", answer);
    expect(await addressed()).toBe(true);
  }));

  test("an admin an incident report is hidden from is never told there is one, open or addressed", () => inApp(async (app) => {
    const [ada, tagged] = [await app.admin(), await app.admin()];
    const [before, counted] = [await urgent(app, tagged), await count(app, tagged)];
    const id = await incident(app, [tagged]);
    expect((await urgent(app, ada)).open).toContainEqual(expect.objectContaining({ title: "Address Rae Porter's incident report", to: `/admin/incidents#incident-${id}` }));
    expect([await urgent(app, tagged), await count(app, tagged)]).toEqual([before, counted]);
    await app.as(ada).post("/admin/incidents", { incidentId: id, how: "Talked", addressed: true });
    expect([await urgent(app, tagged), await count(app, tagged)]).toEqual([before, counted]);
  }));
});
