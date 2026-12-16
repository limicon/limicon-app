import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, publishSession, setName, signIn, signInLink, withDb } from "./support";

test("deactivating takes the member's sessions off the calendar, and a co-host can't put them back", async ({ browser, page, request }) => {
  const hostEmail = newEmail();
  await signIn(page, request, hostEmail);
  await setName(hostEmail, "Hollis", "Leaver");
  await giveTicket(hostEmail);
  const coHostEmail = newEmail();
  const coHost = await browser.newPage();
  await signIn(coHost, request, coHostEmail);
  await setName(coHostEmail, "Cam", "Cohost");
  await giveTicket(coHostEmail);
  const title = `Leaving ${crypto.randomUUID().slice(0, 8)}`;
  const sessionId = await publishSession({
    hostEmail, title, startsAt: new Date(Date.now() + 86_400_000).toISOString(), minutes: 60, timeZone: "UTC",
  });
  await withDb(async (sql) => {
    await sql`insert into public.session_hosts (session_id, profile_id, role) select ${sessionId}, id, 'co-host' from auth.users where email = ${coHostEmail}`;
    await sql`insert into public.admin_permissions (profile_id, permission) select id, 'bookkeeper' from auth.users where email = ${hostEmail}`;
  });
  // They're also going to a session the co-host runs.
  const attendingId = await publishSession({
    hostEmail: coHostEmail, title: `Staying ${title}`, startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), minutes: 60, timeZone: "UTC",
  });
  await withDb((sql) => sql`insert into public.session_rsvps (session_id, profile_id, status) select ${attendingId}, id, 'registered' from auth.users where email = ${hostEmail}`);
  await coHost.goto("/members/schedule");
  await expect(coHost.getByRole("main").getByText(title, { exact: true })).toBeVisible();

  await page.goto("/members/settings");
  const dialog = page.getByRole("dialog", { name: "Deactivate your account?" });
  await expect(async () => {
    await page.getByRole("button", { name: "Deactivate my account" }).click({ timeout: 1000 });
    await expect(dialog).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(dialog).toContainText("come off the calendar");
  await dialog.getByRole("button", { name: "Deactivate my account" }).click();
  await expect(page).toHaveURL("/sign-in?deactivated");

  await coHost.goto("/members/schedule");
  await expect(coHost.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(coHost.getByRole("main").getByText(`Staying ${title}`, { exact: true })).toBeVisible();
  await expect(coHost.getByRole("main").getByText(title, { exact: true })).toHaveCount(0);
  expect(await withDb((sql) => sql`select 1 from public.session_rsvps where session_id = ${attendingId}`)).toHaveLength(0);
  await coHost.goto("/members/schedule?view=hosting");
  await coHost.getByRole("button", { name: new RegExp(`Publish to Calendar.*${title}`) }).click();
  await expect(coHost.getByText("host has a deactivated account")).toBeVisible();

  const record = await withDb((sql) => sql`
    select x.reason, s.published from public.admin_role_removals x join auth.users u on u.id = x.profile_id, public.sessions s
    where u.email = ${hostEmail} and s.id = ${sessionId}
  `);
  expect(record.map((r) => [r.reason, r.published])).toEqual([["Account was deactivated", false]]);
});

test("a member deactivates their own account, and it stays closed on every device", async ({ browser, page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await setName(email, "Wren", "Leaver");
  await giveTicket(email);
  const otherDevice = await browser.newContext({ storageState: await page.context().storageState() });
  const otherPage = await otherDevice.newPage();
  await otherPage.goto("/members");
  await expect(otherPage).toHaveURL("/members");

  // Cancel changes nothing.
  await page.goto("/members/settings");
  const section = page.getByRole("region", { name: "Deactivate my account" });
  const dialog = page.getByRole("dialog", { name: "Deactivate your account?" });
  // Clicks until the page has loaded enough to open the window, and not again once it's open:
  // the window has its own Deactivate my account button inside the section.
  const openDialog = () =>
    expect(async () => {
      if (!(await dialog.isVisible())) await section.getByRole("button", { name: "Deactivate my account" }).click({ timeout: 1000 });
      await expect(dialog).toBeVisible({ timeout: 1000 });
    }).toPass();
  await openDialog();
  await expect(dialog).toContainText("This doesn't delete your data");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page).toHaveURL("/members/settings");

  await openDialog();
  await dialog.getByRole("button", { name: "Deactivate my account" }).click();
  await expect(page).toHaveURL("/sign-in?deactivated");
  await expect(page.getByRole("status")).toContainText("Your account is deactivated");

  // The other device is closed at once, tickets included.
  await otherPage.goto("/members");
  await expect(otherPage).toHaveURL("/members-only");
  await expect(otherPage.getByRole("main")).toContainText("You deactivated this account");
  await otherPage.goto("/tickets");
  await expect(otherPage).toHaveURL("/members-only");
  await otherDevice.close();

  // Signing in again doesn't reopen it. `signInLink` expects one email, so the first goes.
  await request.delete(`${process.env.MAILPIT_URL}/api/v1/search`, { params: { query: `to:"${email}"` } });
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
  await page.goto(await signInLink(request, email));
  await expect(page).toHaveURL("/members-only");
  await expect(page.getByRole("main")).toContainText("You deactivated this account");
});
