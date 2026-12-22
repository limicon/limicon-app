import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

// A test's changes all share its one database transaction, and restoring puts back everything
// deleted in the same one, so each test here deletes only what it restores.

/** The logged delete of a row, found by a value in one of its columns. */
async function deletionOf(app: TestApp, table: string, column: string, value: string) {
  const [row] = await app.db<{ id: string }[]>`
    select id from public.change_log where table_name = ${table} and action = 'delete' and old_row ->> ${column} = ${value} order by id desc limit 1
  `;
  return Number(row!.id);
}
const restore = (app: TestApp, who: Person, changeId: number | string, query = "") => app.as(who).post(`/admin/archive${query}`, { changeId });
const rolesOf = (app: TestApp, who: Person) => app.db`select permission, teams from public.admin_permissions where profile_id = ${who.id}`;

describe("restoring from the Archive", () => {
  test("a deleted FAQ entry comes back as it was, once, on the page the admin was reading", () => inApp(async (app) => {
    const admin = await app.admin({ first: "Ada" });
    const question = `Is there parking? ${crypto.randomUUID()}`;
    await app.as(admin).post("/admin/faq", { intent: "add", question, answer: "Yes, behind the hall.", category: "about", published: true });
    const [entry] = await app.db`select * from public.faq_entries where question = ${question}`;
    await app.as(admin).post("/admin/faq", { intent: "delete", entryId: entry!.id });
    expect((await app.as(admin).get(`/admin/archive?show=deleted&kind=faq_entries&actor=${admin.id}`)).text).toContain(question);

    const change = await deletionOf(app, "faq_entries", "question", question);
    expect((await restore(app, admin, change, "?kind=faq_entries")).location).toBe("/admin/archive?kind=faq_entries&restored=1");
    expect(await app.db`select * from public.faq_entries where question = ${question}`).toEqual([entry]);
    expect((await restore(app, admin, change)).location).toBe("/admin/archive?restored=0");
    expect((await app.as(admin).get("/admin/archive?restored=0")).text).toContain("Nothing was restored.");
  }));

  test("a role comes back to someone removed from it by mistake", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["website"])];
    const [held] = await rolesOf(app, helper);
    await app.as(admin).post(`/admin/users/${helper.id}`, { intent: "set-roles", reason: "By mistake" });
    expect(await rolesOf(app, helper)).toEqual([]);
    await restore(app, admin, await deletionOf(app, "admin_permissions", "profile_id", helper.id));
    expect(await rolesOf(app, helper)).toEqual([held]);
  }));

  test("a deactivated account doesn't get its roles back, until it's reactivated", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["website"])];
    await app.as(admin).post(`/admin/users/${helper.id}`, { intent: "deactivate" });
    const change = await deletionOf(app, "admin_permissions", "profile_id", helper.id);
    expect((await restore(app, admin, change)).location).toBe("/admin/archive?restored=0");
    expect(await rolesOf(app, helper)).toEqual([]);

    await app.as(admin).post(`/admin/users/${helper.id}`, { intent: "reactivate" });
    expect((await restore(app, admin, change)).location).toBe("/admin/archive?restored=1");
    expect(await rolesOf(app, helper)).toHaveLength(1);
  }));

  test("only the Organizing Team puts someone back on it, by role or by invitation", () => inApp(async (app) => {
    const [lead, tech] = [await app.admin({ teams: ["organizing"] }), await app.admin({ teams: ["tech"] })];
    const email = `new-${crypto.randomUUID()}@example.org`;
    await app.as(lead).post("/admin/team", { intent: "invite", permission: "full", email, teams: "1", team: "organizing" });
    await app.as(lead).post("/admin/team", { intent: "cancel", permission: "full", email });
    const change = await deletionOf(app, "admin_invitations", "email", email);
    const waiting = () => app.db`select teams from public.admin_invitations where email = ${email}`;

    expect((await restore(app, tech, change)).location).toBe("/admin/archive?restored=0");
    expect(await waiting()).toEqual([]);
    expect((await restore(app, lead, change)).location).toBe("/admin/archive?restored=1");
    expect(await waiting()).toEqual([{ teams: ["organizing"] }]);
  }));

  test("a member's own deleted comment can't be put back in front of people", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.member({ first: "Bo" })];
    const [post] = await app.db<{ id: string }[]>`insert into public.community_posts (author_id, body) values (${bo.id}, 'Second thoughts') returning id`;
    await app.db`delete from public.community_posts where id = ${post!.id}`;
    expect((await restore(app, admin, await deletionOf(app, "community_posts", "id", post!.id))).location).toBe("/admin/archive?restored=0");
    expect(await app.db`select 1 from public.community_posts where id = ${post!.id}`).toEqual([]);
  }));

  test("something that isn't a logged change is not found", () => inApp(async (app) => {
    const admin = await app.admin();
    for (const id of ["", "0", "-1", "1.5", "abc"]) expect((await restore(app, admin, id)).status, id).toBe(404);
  }));
});
