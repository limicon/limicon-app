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
  expect((await app.as(ada).post(PREVIEW, { "details.intro": "Type your address. Questions? hello@example.org" })).status).toBe(200);
  expect((await app.as(grace).post(PREVIEW, { "details.signIn": "Send my link" })).status).toBe(200);
  const page = await app.visitor.get("/tickets?new");
  expect(page.text).toContain("Type your address.");
  expect(page.text).toContain("Send my link");

  // Going back to the original removes the edit.
  const { ORIGINAL_WORDING } = await import("../../lib/registration-wording");
  await app.as(ada).post(PREVIEW, { "details.signIn": ORIGINAL_WORDING["details.signIn"]! });
  const [row] = await app.db`select texts, updated_by from public.member_forms where id = 'registration'`;
  expect(row).toEqual({ texts: { "details.intro": "Type your address. Questions? hello@example.org" }, updated_by: ada.id });
  expect((await app.as(ada).post(PREVIEW, { "details.signIn": "" })).status).toBe(400);
}));

test("any admin may look, but changing the wording takes the website or settings privilege", () => inApp(async (app) => {
  await app.edition();
  const helper = await app.helper(["orders"]);
  expect((await app.as(helper).get(PREVIEW)).status).toBe(200);
  expect((await app.as(helper).post(PREVIEW, { "details.signIn": "Mine" })).status).toBe(403);
  for (const privilege of ["website", "settings"] as const) {
    expect((await app.as(await app.helper([privilege])).post(PREVIEW, { "details.signIn": "Mine" })).status).toBe(200);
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
}));
