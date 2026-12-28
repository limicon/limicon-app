import { expect, test } from "vitest";

import { connectTestApp } from "../../test/app";

const { inApp } = connectTestApp();
const PREVIEW = "/admin/limicon/registration";

test("admins read every version of every step, and looking saves nothing", () => inApp(async (app) => {
  await app.edition();
  const { PREVIEW_STEPS } = await import("../../lib/registration-wording");
  const admin = await app.admin();
  // Only this admin's: other test runs may be adding rows of their own.
  const count = async () => (await app.db`select (select count(*) from public.registrations where profile_id = ${admin.id}) + (select count(*) from public.orders where buyer_id = ${admin.id}) + (select count(*) from public.registration_answers where profile_id = ${admin.id}) as n`)[0]!.n;
  for (const step of PREVIEW_STEPS) {
    for (const [version] of step.versions) {
      const page = await app.as(admin).get(`${PREVIEW}?step=${step.id}&version=${version}`);
      expect(page.status, `${step.id} ${version}`).toBe(200);
    }
  }
  expect(await count()).toBe("0");
}));

test("saved wording shows on the real page, and two admins' edits both stay", () => inApp(async (app) => {
  const { id } = await app.edition();
  await app.db`update public.editions set registration_open = true where id = ${id}`;
  await app.db`delete from public.member_forms where id = 'registration'`;
  const [ada, grace] = [await app.admin(), await app.admin()];
  expect((await app.as(ada).post(PREVIEW, { "email.intro": "Type your address. Questions? hello@example.org" })).status).toBe(200);
  expect((await app.as(grace).post(PREVIEW, { "email.button": "Send my link" })).status).toBe(200);
  const page = await app.visitor.get("/tickets");
  expect(page.text).toContain("Type your address.");
  expect(page.text).toContain("Send my link");

  // Going back to the original removes the edit.
  const { ORIGINAL_WORDING } = await import("../../lib/registration-wording");
  await app.as(ada).post(PREVIEW, { "email.button": ORIGINAL_WORDING["email.button"]! });
  const [row] = await app.db`select texts, updated_by from public.member_forms where id = 'registration'`;
  expect(row).toEqual({ texts: { "email.intro": "Type your address. Questions? hello@example.org" }, updated_by: ada.id });
  expect((await app.as(ada).post(PREVIEW, { "email.button": "" })).status).toBe(400);
}));

test("any admin may look, but changing the wording takes the website or settings privilege", () => inApp(async (app) => {
  await app.edition();
  const helper = await app.helper(["orders"]);
  expect((await app.as(helper).get(PREVIEW)).status).toBe(200);
  expect((await app.as(helper).post(PREVIEW, { "email.button": "Mine" })).status).toBe(403);
  for (const privilege of ["website", "settings"] as const) {
    expect((await app.as(await app.helper([privilege])).post(PREVIEW, { "email.button": "Mine" })).status).toBe(200);
  }
}));

test("the real pages offer Edit to those who may, opening the step they're on", () => inApp(async (app) => {
  const { id } = await app.edition();
  const BUTTON = "Edit this page";
  const editor = await app.helper(["website"]);
  const page = await app.as(editor).get("/tickets");
  expect(page.html).toContain(BUTTON);
  expect(page.html).toContain("from=tickets&amp;edit=1&amp;step=contact&amp;version=new");
  expect((await app.as(await app.helper(["orders"])).get("/tickets")).html).not.toContain(BUTTON);

  await app.db`update public.editions set registration_open = true where id = ${id}`;
  expect((await app.visitor.get("/tickets")).html).not.toContain(BUTTON);
  expect((await app.as(await app.person()).get("/tickets")).html).not.toContain(BUTTON);

  // The profile step, in the Members area.
  const holder = await app.admin();
  await app.ticket(holder, "paid");
  await app.db`insert into public.registrations (profile_id, edition_id, welcome_step) values (${holder.id}, ${id}, 'profile') on conflict (profile_id, edition_id) do update set welcome_step = 'profile'`;
  expect((await app.as(holder).get("/members/profile")).html).toContain("from=profile&amp;edit=1&amp;step=profile");
}));

test("a Required box makes the profile step ask for that answer, and only while registering", () => inApp(async (app) => {
  await app.edition();
  const editor = app.as(await app.helper(["website"]));
  expect((await editor.post(PREVIEW, { "required.bio": "yes", "required.musicKey": "yes", "required.firstName": "no" })).status).toBe(200);
  // Another admin's change leaves the rest as they were.
  expect((await editor.post(PREVIEW, { "required.musicKey": "no" })).status).toBe(200);

  const EDIT = "/members/profile";
  const registering = async (first: string) => {
    const who = await app.member({ first });
    await app.db`update public.registrations set welcome_step = 'profile' where profile_id = ${who.id}`;
    return who;
  };
  const step = async (id: string) => (await app.db`select welcome_step from public.registrations where profile_id = ${id}`)[0]!.welcome_step;

  const ada = await registering("Ada");
  expect((await app.as(ada).get(EDIT)).text).toContain("Bio (required)");
  const refused = await app.as(ada).post(EDIT, { firstName: "Ada" });
  expect(refused.status).toBe(400);
  expect(refused.actionData.errors).toEqual({ bio: "Write a bio to continue." });
  expect(await step(ada.id)).toBe("profile");
  expect((await app.as(ada).post(EDIT, { firstName: "Ada", bio: "I count." })).location).toBe("/members?arrived");

  // Afterwards the bio may go.
  expect((await app.as(ada).get(EDIT)).text).not.toContain("(required)");
  expect((await app.as(ada).post(EDIT, { firstName: "Ada" })).location).toBe(`/members/people/${ada.id}`);

  // Someone returning can't skip past a required question they've never answered.
  const grace = await registering("Grace");
  await app.db`update public.profiles set headline = 'Back again' where id = ${grace.id}`;
  expect((await app.as(grace).get(EDIT)).text).not.toContain("skip this step");
  await app.as(grace).post(EDIT, { intent: "skip" });
  expect(await step(grace.id)).toBe("profile");
  await app.db`update public.profiles set bio = 'Still here.' where id = ${grace.id}`;
  expect((await app.as(grace).get(EDIT)).text).toContain("skip this step");
  expect((await app.as(grace).post(EDIT, { intent: "skip" })).location).toBe("/members?arrived");
}));
