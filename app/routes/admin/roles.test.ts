import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const rolesOf = async (app: TestApp, who: Person) =>
  (await app.db<{ permission: string }[]>`select permission from public.admin_permissions where profile_id = ${who.id} order by permission`).map((r) => r.permission);
const teamsOf = async (app: TestApp, who: Person) =>
  (await app.db<{ teams: string[] }[]>`select teams from public.admin_permissions where profile_id = ${who.id} and permission = 'full'`)[0]?.teams;
const invitationsTo = (app: TestApp, email: string) =>
  app.db`select permission, teams from public.admin_invitations where email = ${email} order by permission`;
const newAddress = () => `new-${crypto.randomUUID()}@example.org`;

describe("inviting to a role", () => {
  test("someone with an account has the role straight away, and a second invitation says so", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.person({ first: "Bo" })];
    const invite = () => app.as(admin).post("/admin/team", { intent: "invite", permission: "bookkeeper", email: ` ${bo.email.toUpperCase()} ` });
    expect((await invite()).location).toBe("/admin/team?done=granted");
    expect(await rolesOf(app, bo)).toEqual(["bookkeeper"]);
    expect((await invite()).location).toBe("/admin/team?done=already");
    expect((await app.as(admin).get("/admin/team?done=already")).text).toContain("They already have that role");
  }));

  test("someone new gets the role and its teams the first time they sign in, whatever the case of their address", () => inApp(async (app) => {
    const admin = await app.admin({ teams: ["organizing"] });
    const email = newAddress();
    const sent = await app.as(admin).post("/admin/team", { intent: "invite", permission: "full", email, teams: "1", team: ["organizing", "made-up"] });
    expect(sent.location).toBe("/admin/team?done=invited");
    expect((await app.as(admin).get("/admin/team")).text).toContain(email);

    const newcomer = await app.person({ email: email.toUpperCase() });
    expect(await rolesOf(app, newcomer)).toEqual(["full"]);
    expect(await teamsOf(app, newcomer)).toEqual(["organizing"]);
    expect(await invitationsTo(app, email)).toEqual([]);
  }));

  test("a cancelled invitation gives nothing, and the address's other invitations stay", () => inApp(async (app) => {
    const admin = await app.admin();
    const email = newAddress();
    for (const permission of ["full", "bookkeeper"]) await app.as(admin).post("/admin/team", { intent: "invite", permission, email });
    expect((await app.as(admin).post("/admin/team", { intent: "cancel", permission: "full", email })).location).toBe("/admin/team?done=cancelled");
    expect(await rolesOf(app, await app.person({ email }))).toEqual(["bookkeeper"]);
  }));

  test("a bad address, an unknown role and a deactivated account are refused", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.person()];
    await app.db`update public.profiles set deactivated_at = now() where id = ${bo.id}`;
    const invite = (permission: string, email: string) => app.as(admin).post("/admin/team", { intent: "invite", permission, email });

    const typo = await invite("bookkeeper", "not an address");
    expect([typo.status, typo.actionData.input]).toEqual([400, "not an address"]);
    expect((await invite("made-up", bo.email)).status).toBe(404);
    const closed = await invite("full", bo.email);
    expect([closed.status, closed.actionData.error]).toEqual([409, expect.stringContaining("deactivated")]);
    expect(await rolesOf(app, bo)).toEqual([]);
  }));
});

describe("the Organizing Team", () => {
  test("an admin who isn't on it can't put themselves, another admin or a newcomer on it", () => inApp(async (app) => {
    await app.admin({ teams: ["organizing"] });
    const [tech, other] = [await app.admin({ teams: ["tech"] }), await app.admin()];
    const email = newAddress();
    const organizing = { teams: "1", team: ["organizing"] };
    const refused = async (path: string, fields: Record<string, string | string[]>) => {
      const page = await app.as(tech).post(path, { ...fields, ...organizing });
      expect(page.status, `${path} ${fields.intent}`).toBeGreaterThanOrEqual(403);
      expect(page.text).toContain("Only someone on the Organizing Team can change who's on it.");
    };
    await refused("/admin/team", { intent: "set-teams", profileId: tech.id });
    await refused("/admin/team", { intent: "set-teams", profileId: other.id });
    await refused("/admin/team", { intent: "invite", permission: "full", email: other.email });
    await refused("/admin/team", { intent: "invite", permission: "full", email });
    await refused(`/admin/users/${tech.id}`, { intent: "set-roles", role: ["full"] });
    await refused("/admin/users", { profileId: tech.id, role: ["full"] });
    expect([await teamsOf(app, tech), await teamsOf(app, other), await invitationsTo(app, email)]).toEqual([["tech"], [], []]);
  }));

  test("one of its members adds an admin, and changes the teams an invitation gives", () => inApp(async (app) => {
    const [lead, other] = [await app.admin({ teams: ["organizing"] }), await app.admin()];
    const email = newAddress();
    await app.as(lead).post("/admin/team", { intent: "invite", permission: "full", email });
    expect((await app.as(lead).post("/admin/team", { intent: "set-teams", profileId: other.id, teams: "1", team: ["organizing", "tech"] })).location).toBe("/admin/team?done=teams");
    await app.as(lead).post("/admin/team", { intent: "set-teams", email, teams: "1", team: ["tech"] });
    expect([...(await teamsOf(app, other))!].sort()).toEqual(["organizing", "tech"]);
    expect(await invitationsTo(app, email)).toEqual([{ permission: "full", teams: ["tech"] }]);
  }));

  test("only admins have teams, and a form without the team boxes changes nobody's", () => inApp(async (app) => {
    const [lead, helper] = [await app.admin({ teams: ["organizing"] }), await app.helper(["website"])];
    const set = (fields: Record<string, string>) => app.as(lead).post("/admin/team", { intent: "set-teams", ...fields });
    expect((await set({ profileId: helper.id, teams: "1", team: "tech" })).status).toBe(404);
    expect((await set({ teams: "1", team: "tech" })).status).toBe(404);
    expect((await set({ profileId: lead.id })).status).toBe(404);
    expect(await teamsOf(app, lead)).toEqual(["organizing"]);
  }));
});

describe("taking a role away", () => {
  test("needs a reason, which the Team page and the person's page keep", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin({ first: "Ada" }), await app.helper(["website"], { first: "Bo" })];
    const [role] = await rolesOf(app, helper);
    const revoke = (reason: string) => app.as(admin).post("/admin/team", { intent: "revoke", profileId: helper.id, permission: role, reason });
    const silent = await revoke("  ");
    expect([silent.status, silent.actionData.error]).toEqual([409, "Say why you're removing the role."]);
    expect(await rolesOf(app, helper)).toEqual([role]);

    const reason = `Moved away ${crypto.randomUUID()}`;
    expect((await revoke(reason)).location).toBe("/admin/team?done=revoked");
    expect(await rolesOf(app, helper)).toEqual([]);
    expect((await app.as(helper).get("/admin")).status).toBe(404);
    for (const path of ["/admin/team", `/admin/users/${helper.id}`]) expect((await app.as(admin).get(path)).text).toContain(reason);
  }));

  test("an admin can't take Admin from another admin on any page, but can step down themselves", () => inApp(async (app) => {
    const [ada, bo] = [await app.admin({ first: "Ada" }), await app.admin({ first: "Bo" })];
    const reason = "Too many admins";
    const tries: [string, Record<string, string>][] = [
      ["/admin/team", { intent: "revoke", profileId: bo.id, permission: "full", reason }],
      ["/admin/users", { profileId: bo.id, role: "bookkeeper", reason }],
      [`/admin/users/${bo.id}`, { intent: "set-roles", reason }],
    ];
    for (const [path, fields] of tries) {
      const page = await app.as(ada).post(path, fields);
      expect(page.status, path).toBe(409);
      expect(page.text, path).toContain("Admins can't remove admin status from someone else.");
    }
    expect(await rolesOf(app, bo)).toEqual(["full"]);

    expect((await app.as(ada).post("/admin/users?role=admin&page=2", { profileId: ada.id, reason })).location).toBe("/admin/users?role=admin&page=2&done=role");
    expect(await rolesOf(app, ada)).toEqual([]);
  }));

  test("the Team page answers not found for nobody in particular, and refuses an unknown intent", () => inApp(async (app) => {
    const admin = await app.admin();
    const post = async (fields: Record<string, string>) => (await app.as(admin).post("/admin/team", fields)).status;
    expect(await post({ intent: "revoke", profileId: "1", permission: "full" })).toBe(404);
    expect(await post({ intent: "revoke", profileId: admin.id })).toBe(404);
    expect(await post({ intent: "cancel", permission: "full" })).toBe(404);
    expect(await post({ intent: "promote" })).toBe(400);
  }));
});

describe("changing roles from the Users page", () => {
  test("a role that sees orders opens the page, but can't give itself or anyone a role", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["orders"]), await app.person()];
    expect((await app.as(clerk).get("/admin/users")).data("routes/admin/users")).toMatchObject({ isAdmin: false, canResubscribe: false });
    const held = await rolesOf(app, clerk);
    for (const who of [clerk, bo]) {
      const page = await app.as(clerk).post("/admin/users", { profileId: who.id, role: [...held, "full"], reason: "Promotion" });
      expect(page.status).toBe(403);
    }
    expect([await rolesOf(app, clerk), await rolesOf(app, bo)]).toEqual([held, []]);
  }));

  test("an admin sets several roles at once, ignoring any that don't exist", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.person()];
    await app.as(admin).post(`/admin/users/${bo.id}`, { intent: "set-roles", role: ["bookkeeper", "made-up", "full"] });
    expect(await rolesOf(app, bo)).toEqual(["bookkeeper", "full"]);
    expect((await app.as(admin).post("/admin/users", { profileId: "nobody", role: "full" })).status).toBe(404);
  }));
});

describe("editing a role", () => {
  test("a new role is made from its name and ticks, and opens only the pages it names", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.person()];
    const name = `Editors ${crypto.randomUUID().slice(0, 8)}`;
    expect((await app.as(admin).post("/admin/roles/new", { name, privilege: ["website", "admin"] })).location).toBe("/admin/team?done=created");
    const [role] = await app.db<{ key: string; privileges: string[] }[]>`select key, privileges from public.admin_roles where name = ${name}`;
    expect(role!.privileges).toEqual(["website"]);

    await app.as(admin).post("/admin/team", { intent: "invite", permission: role!.key, email: bo.email });
    expect((await app.as(bo).get("/admin/faq")).status).toBe(200);
    expect((await app.as(bo).get("/admin/team")).status).toBe(403);
    // Taking the privilege off the role closes the page to whoever holds it.
    await app.as(admin).post(`/admin/roles/${role!.key}`, { name, privilege: ["updates"] });
    expect((await app.as(bo).get("/admin/faq")).status).toBe(403);
  }));

  test("a name that's taken, blank or Admin is refused, keeping what was ticked", () => inApp(async (app) => {
    const admin = await app.admin();
    for (const name of ["", "ADMIN", "bookKeeper", "x".repeat(61)]) {
      const page = await app.as(admin).post("/admin/roles/new", { name, privilege: ["orders"] });
      expect(page.status, name).toBe(400);
      expect(page.actionData, name).toMatchObject({ input: { name, privileges: ["orders"] }, errors: { name: expect.any(String) } });
    }
  }));

  test("the Admin role can't be opened, renamed, weakened or deleted", () => inApp(async (app) => {
    const admin = await app.admin();
    const before = await app.db`select * from public.admin_roles where key = 'full'`;
    expect((await app.as(admin).get("/admin/roles/full")).location).toBe("/admin/team");
    expect((await app.as(admin).post("/admin/roles/full", { name: "Everything", privilege: ["orders"] })).location).toBe("/admin/team");
    expect((await app.as(admin).post("/admin/roles/full", { intent: "delete" })).location).toBe("/admin/team");
    expect(await app.db`select * from public.admin_roles where key = 'full'`).toEqual(before);
  }));

  test("a role someone is invited to can't be deleted until the invitation is cancelled", () => inApp(async (app) => {
    const admin = await app.admin();
    const key = `t_${crypto.randomUUID().slice(0, 8)}`;
    await app.db`insert into public.admin_roles (key, name, privileges) values (${key}, ${key}, '{orders}')`;
    const email = newAddress();
    await app.as(admin).post("/admin/team", { intent: "invite", permission: key, email });
    const kept = await app.as(admin).post(`/admin/roles/${key}`, { intent: "delete" });
    expect([kept.status, kept.actionData.errors.form]).toEqual([409, expect.stringContaining("invited to this role")]);
    await app.as(admin).post("/admin/team", { intent: "cancel", permission: key, email });
    expect((await app.as(admin).post(`/admin/roles/${key}`, { intent: "delete" })).location).toBe("/admin/team?done=deleted");
  }));

  test("saving a role another admin has deleted says so, rather than that it's saved", () => inApp(async (app) => {
    const admin = await app.admin();
    expect((await app.as(admin).get("/admin/roles/long_gone")).status).toBe(404);
    expect((await app.as(admin).post("/admin/roles/long_gone", { name: "Long gone", privilege: ["orders"] })).status).toBe(404);
  }));
});
