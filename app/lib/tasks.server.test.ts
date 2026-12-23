import { describe, expect, test } from "vitest";

import { setUserRoles } from "./admin-roles.server";
import type { Db } from "./db.server";
import { createContactThread } from "./inbox.server";
import {
  addComment,
  completeTask,
  countMyOpenTasks,
  createTask,
  flagEmail,
  getTask,
  listComments,
  listEmailFlags,
  listTaggedComments,
  listTaskPeople,
  listTasks,
  resolveTaskMentions,
  setTaskStatus,
  unflagEmail,
  updateTask,
  type TaskViewer,
} from "./tasks.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, first: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`tasks-test-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${first} where id = ${user!.id}`;
  return user!.id;
}

/** Ada is an Admin; Bo reads the inbox; Cy holds a role without it. */
async function team(tx: Db) {
  await tx`delete from public.admin_tasks`;
  const ada = await account(tx, "Ada");
  const bo = await account(tx, "Bo");
  const cy = await account(tx, "Cy");
  await setUserRoles(tx, ada, ["full"], ada);
  await tx`insert into public.admin_roles (key, name, privileges) values ('tasks_mail', 'Mail', '{inbox}'), ('tasks_site', 'Site', '{website}')`;
  await setUserRoles(tx, bo, ["tasks_mail"], ada);
  await setUserRoles(tx, cy, ["tasks_site"], ada);
  const viewers: Record<"ada" | "bo" | "cy", TaskViewer> = {
    ada: { id: ada, isAdmin: true, canInbox: true },
    bo: { id: bo, isAdmin: false, canInbox: true },
    cy: { id: cy, isAdmin: false, canInbox: false },
  };
  return { ...viewers, id: { ada, bo, cy } };
}

const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

describe("tasks", () => {
  test("people with roles see their own tasks; Admins can see all; completing moves it for everyone on it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const t = await team(tx);
      const people = await listTaskPeople(tx);
      expect(people.map((p) => p.id)).toEqual(expect.arrayContaining([t.id.ada, t.id.bo, t.id.cy]));

      const hall = await createTask(tx, t.id.ada, { title: "Book the hall", people: [t.id.bo, t.id.cy], dueOn: "2027-01-05" });
      await createTask(tx, t.id.ada, { title: "Order badges", people: [t.id.ada], dueOn: null });

      expect(titles((await listTasks(tx, t.bo, false)).open)).toEqual(["Book the hall"]);
      expect(titles((await listTasks(tx, t.cy, false)).open)).toEqual(["Book the hall"]);
      // Only Admins see everything; anyone else asking for all gets their own.
      expect(titles((await listTasks(tx, t.cy, true)).open)).toEqual(["Book the hall"]);
      // Newest first.
      expect(titles((await listTasks(tx, t.ada, true)).open)).toEqual(["Order badges", "Book the hall"]);
      expect(await countMyOpenTasks(tx, t.cy)).toBe(1);
      expect(await getTask(tx, hall, t.ada)).toMatchObject({ dueOn: "2027-01-05", canWork: true });

      // Ada can't complete a task twice, and Cy's completing it moves it for Bo too.
      expect(await completeTask(tx, hall, t.cy, { body: "Paid the deposit", mentions: [] })).toBe(true);
      expect(await completeTask(tx, hall, t.bo)).toBe(false);
      const bo = await listTasks(tx, t.bo, false);
      expect(bo.open).toEqual([]);
      expect(bo.completed[0]).toMatchObject({ title: "Book the hall", completedByName: "Cy" });
      expect((await listComments(tx, hall)).at(-1)).toMatchObject({ body: "Paid the deposit", onCompleting: true, authorName: "Cy" });
      expect(await setTaskStatus(tx, hall, t.bo, "in_progress")).toBe(true);
      expect((await listTasks(tx, t.bo, false)).open[0]).toMatchObject({ title: "Book the hall", inProgress: true, completedAt: null });
      expect(titles((await listTasks(tx, t.bo, false)).open)).toEqual(["Book the hall"]);

      // Changing the people takes it off the list of whoever left it.
      expect(await updateTask(tx, hall, t.cy, { title: "Book the big hall", people: [t.id.bo], dueOn: null })).toBe(true);
      expect((await listTasks(tx, t.cy, false)).open).toEqual([]);
      expect(await updateTask(tx, hall, t.cy, { title: "Mine now", people: [t.id.cy], dueOn: null })).toBe(false);
      expect(await getTask(tx, hall, t.bo)).toMatchObject({ title: "Book the big hall", dueOn: null, people: [{ id: t.id.bo, name: "Bo" }] });
    });
  });

  test("a comment's tags list it for the people tagged, who can open the task but not change it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const t = await team(tx);
      const task = await createTask(tx, t.id.ada, { title: "Print signs", people: [t.id.bo], dueOn: null });
      expect(await getTask(tx, task, t.cy)).toBeNull();
      expect(await addComment(tx, task, t.cy, "Can I help?", [])).toBe(false);

      const people = await listTaskPeople(tx);
      const mentions = resolveTaskMentions("Ask @Cy about fonts", [t.id.cy, t.id.ada], people);
      expect(mentions).toEqual([{ id: t.id.cy, name: "Cy" }]);
      expect(await addComment(tx, task, t.bo, "Ask @Cy about fonts", mentions)).toBe(true);

      expect(await listTaggedComments(tx, t.id.cy)).toEqual([expect.objectContaining({ taskId: task, taskTitle: "Print signs", body: "Ask @Cy about fonts", authorName: "Bo" })]);
      // Tagged isn't responsible: it stays off Cy's tasks.
      expect((await listTasks(tx, t.cy, false)).open).toEqual([]);
      expect(await getTask(tx, task, t.cy)).toMatchObject({ canWork: false });
      expect(await completeTask(tx, task, t.cy)).toBe(false);
      expect(await addComment(tx, task, t.cy, "Sure", [])).toBe(true);
    });
  });

  test("tagging the Organizing Team tags everyone on it once, but not the writer or other roles", async () => {
    await inRolledBackTransaction(async (tx) => {
      const t = await team(tx);
      const dee = await account(tx, "Dee");
      await setUserRoles(tx, dee, ["full"], t.id.ada);
      await tx`update public.admin_permissions set teams = '{organizing}' where profile_id in ${tx([t.id.ada, dee])} and permission = 'full'`;
      const people = await listTaskPeople(tx);
      expect(people.filter((p) => [t.id.ada, t.id.bo, t.id.cy, dee].includes(p.id) && p.organizing).map((p) => p.name)).toEqual(["Ada", "Dee"]);

      const task = await createTask(tx, t.id.ada, { title: "Read the budget", people: [t.id.bo], dueOn: null });
      const body = "@organizing team please read, @Dee first";
      const mentions = resolveTaskMentions(body, [dee], people);
      expect(mentions).toEqual([{ id: "organizing", name: "organizing team" }, { id: dee, name: "Dee" }]);
      expect(await addComment(tx, task, t.ada, body, mentions)).toBe(true);
      expect(await listTaggedComments(tx, dee)).toHaveLength(1);
      expect(await listTaggedComments(tx, t.id.ada)).toEqual([]);
      expect(await listTaggedComments(tx, t.id.cy)).toEqual([]);
    });
  });

  test("flagging an email makes it a task on the flagger's list; unflagging erases it while open", async () => {
    await inRolledBackTransaction(async (tx) => {
      const t = await team(tx);
      const thread = (await createContactThread(tx, { name: "Dee", email: "dee@example.org", subject: "tech", message: "Help?" }, null)).id;
      // Emails aren't tasks until flagged.
      expect((await listTasks(tx, t.ada, true)).open).toEqual([]);
      expect(await listEmailFlags(tx, [thread])).toEqual({});

      const id = (await flagEmail(tx, thread, t.id.bo))!;
      expect(await listEmailFlags(tx, [thread])).toEqual({ [thread]: { taskId: id, open: true } });
      expect((await listTasks(tx, t.bo, false)).open).toEqual([
        expect.objectContaining({ title: "Email from Dee", threadId: thread, emailSubject: expect.stringContaining("Contact Form"), people: [{ id: t.id.bo, name: "Bo" }] }),
      ]);
      // Flagging it again adds whoever flags it, still one task.
      expect(await flagEmail(tx, thread, t.id.cy)).toBe(id);
      expect((await getTask(tx, id, t.ada))!.people.map((p) => p.name)).toEqual(["Bo", "Cy"]);

      // Completed, it stays flagged but not open; flagging it again reopens it.
      await completeTask(tx, id, t.bo);
      expect(await listEmailFlags(tx, [thread])).toEqual({ [thread]: { taskId: id, open: false } });
      expect(await unflagEmail(tx, thread, t.bo)).toBe(false);
      await flagEmail(tx, thread, t.id.bo);
      expect(await getTask(tx, id, t.bo)).toMatchObject({ completedAt: null, inProgress: false });

      expect(await flagEmail(tx, crypto.randomUUID(), t.id.bo)).toBeNull();
      expect(await unflagEmail(tx, thread, { id: crypto.randomUUID(), isAdmin: false, canInbox: true })).toBe(false);
      expect(await unflagEmail(tx, thread, t.bo)).toBe(true);
      expect(await listEmailFlags(tx, [thread])).toEqual({});
    });
  });
});
