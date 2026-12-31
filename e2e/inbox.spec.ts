import { expect, test } from "@playwright/test";

import { createAccount, newEmail, setName, signIn, withDb } from "./support";

async function giveRole(email: string, role: string) {
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission) select id, ${role} from auth.users where email = ${email}
  `);
}

test("an admin makes a group, finds it by any word of its name in To, and files an email under Admin", async ({ page, request }) => {
  const admin = newEmail();
  await signIn(page, request, admin);
  await giveRole(admin, "full");
  const helper = newEmail();
  const surname = `Zq${crypto.randomUUID().slice(0, 8)}`;
  await createAccount(helper);
  await setName(helper, "Grace", surname);
  const group = `Welcome crew ${surname}`;

  await page.goto("/admin/inbox/settings");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("navigation", { name: "Inbox settings" }).getByRole("link", { name: "Groups" }).click();
  await expect(page.getByRole("link", { name: /Organizing Team/ })).toBeVisible();
  await page.getByLabel("Name").fill(group);
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("status")).toHaveText("Group created. Add people to it below.");

  // A member picked by name, then an address nobody has an account for.
  await page.getByLabel("Add someone").fill(surname);
  await page.getByRole("option", { name: new RegExp(helper) }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: helper })).toContainText(`Grace ${surname}`);
  await page.getByLabel("Add someone").fill("outside@example.org");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("2 people")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove outside@example.org" }).click();
  await expect(page.getByText("1 person")).toBeVisible();

  await page.goto("/admin/inbox/compose");
  await page.locator("html[data-hydrated]").waitFor();
  const to = page.getByLabel("To", { exact: true });
  await to.fill("organizing");
  await expect(page.getByRole("option", { name: /Organizing Team/ })).toBeVisible();
  await to.fill(`crew ${surname}`);
  await page.getByRole("option", { name: new RegExp(group) }).click();
  await expect(to).toHaveValue(group);
  await page.getByLabel("Subject").fill("Budget");
  await page.getByLabel("File under").selectOption("admin");
  await expect(page.getByText("Every admin sees this in their inbox.")).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(/draft=/);
  await expect(to).toHaveValue(group);
  await expect(page.getByLabel("File under")).toHaveValue("admin");
});

test("an email's menu works from the keyboard", async ({ page, request }) => {
  const admin = newEmail();
  await signIn(page, request, admin);
  await giveRole(admin, "full");
  const subject = `Menu ${crypto.randomUUID().slice(0, 8)}`;
  const [thread] = await withDb((sql) => sql<{ id: string }[]>`
    insert into public.inbox_threads (topic, subject, correspondent_email) values ('admin', ${subject}, 'bo@example.org') returning id
  `);
  try {
    await page.goto(`/admin/inbox?all=1&q=${encodeURIComponent(subject)}`);
    await page.locator("html[data-hydrated]").waitFor();
    const more = page.getByRole("button", { name: `More actions for ${subject}` });
    // Too narrow for the list, so reaching the button scrolls it. The browser reports that scroll
    // after the menu opens, which mustn't close it, though scrolling the list from then on does.
    await page.setViewportSize({ width: 1000, height: 720 });
    const list = more.locator("xpath=ancestor::div[contains(@class, 'overflow-x-auto')]");
    const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await more.evaluate((button: HTMLElement) => { button.focus(); button.click(); });
    await frames();
    expect(await list.evaluate((box) => box.scrollLeft)).toBeGreaterThan(0);
    await expect(page.getByRole("menuitem", { name: "Assign to me" })).toBeFocused();
    await list.evaluate((box) => { box.scrollLeft = 0; });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Assign to me" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("menuitem", { name: "Delete" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Add star" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(more).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Assign to me" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Add star" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: `Remove star from ${subject}` })).toBeVisible();
    await expect(more).toBeFocused();
  } finally {
    await withDb((sql) => sql`delete from public.inbox_threads where id = ${thread!.id}`);
  }
});

test("a role with the inbox but not Admin has no Admin subject or emails, and can't change groups", async ({ page, request }) => {
  const reader = newEmail();
  const role = `mail_${crypto.randomUUID().slice(0, 8).replace(/-/g, "")}`;
  const subject = `Private ${role}`;
  await signIn(page, request, reader);
  const id = await withDb(async (sql) => {
    await sql`insert into public.admin_roles (key, name, privileges) values (${role}, ${role}, '{inbox}')`;
    const [thread] = await sql<{ id: string }[]>`
      insert into public.inbox_threads (topic, subject, correspondent_email) values ('admin', ${subject}, 'bo@example.org') returning id
    `;
    return thread!.id;
  });
  await giveRole(reader, role);

  await page.goto("/admin/inbox/compose");
  await expect(page.getByLabel("File under")).not.toContainText("Admin");
  expect((await page.goto(`/admin/inbox/${id}`))!.status()).toBe(404);
  await page.goto(`/admin/inbox?all=1&q=${role}`);
  await expect(page.getByText(/Nothing matches/)).toBeVisible();

  await page.goto("/admin/inbox/settings/groups");
  await expect(page.getByText("Only admins can create or change groups.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create group" })).toHaveCount(0);
  const refused = await page.request.post("/admin/inbox/settings/groups", { form: { name: "Sneaky" }, headers: { origin: new URL(page.url()).origin } });
  expect(refused.status()).toBe(403);
  // Every admin sees the email, and every role shows wherever roles are picked, so neither stays.
  await withDb(async (sql) => {
    await sql`delete from public.inbox_threads where id = ${id}`;
    await sql`delete from public.admin_permissions where permission = ${role}`;
    await sql`delete from public.admin_roles where key = ${role}`;
  });
});
