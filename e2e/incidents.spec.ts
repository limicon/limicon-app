import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, setName, signIn, withDb } from "./support";

test("a member sends an incident report, and an admin is notified and records how it was addressed", async ({ page, request, browser }) => {
  // Two people sign in.
  test.slow();
  const member = newEmail();
  const admin = newEmail();
  await signIn(page, request, member);
  await giveTicket(member);
  await setName(member, "Ada", "Member");
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, request, admin);
  await setName(admin, "Lin", "Admin");
  await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${admin}`);
  const what = `They kept shouting ${crypto.randomUUID()}`;

  await page.goto("/members");
  await page.getByRole("navigation", { name: "Members" }).getByRole("link", { name: /^Incident Report/ }).click();
  await expect(page.getByRole("heading", { name: "Incident Report", level: 1 })).toBeVisible();
  await expect(page.getByText("harassment of participants in any form is not tolerated")).toBeVisible();
  await page.locator("html[data-hydrated]").waitFor();

  const group = (name: string) => page.getByRole("group", { name });
  await group("How should we follow up").getByLabel("Phone").check();
  // Other questions' names contain this one's.
  const description = page.getByRole("textbox", { name: "What happened?", exact: true });
  await description.fill(what);
  await group("What kind of incident").getByRole("textbox").fill("Something new");
  await expect(group("What kind of incident").getByLabel("Other:")).toBeChecked();
  await page.getByRole("button", { name: "Send report" }).click();

  // Nothing is sent or lost while answers are missing.
  const alert = page.getByRole("alert").filter({ hasText: "Your report hasn't been sent yet" });
  await expect(alert).toBeFocused();
  await expect(description).toHaveValue(what);
  await expect(page.getByText("Enter your phone number, or choose another way to follow up.")).toBeVisible();

  await page.getByLabel("Your phone number").fill("555 0100");
  await page.getByLabel("Date of the incident").fill("2026-01-02");
  await page.getByLabel("Time of the incident").fill("15:30");
  // Nobody is a host in Community, so that role is offered only elsewhere.
  const host = page.getByLabel("Host or co-host of that session or gathering");
  await group("Where did it happen?").getByLabel("In Community or Updates").check();
  await expect(host).toHaveCount(0);
  await group("Where did it happen?").getByRole("textbox").fill("On Miro");
  await expect(host).toHaveCount(2);
  await group("Where did it happen?").getByLabel("During a session").check();
  await expect(host).toHaveCount(2);
  await group("What kind of incident").getByLabel("Deliberate intimidation").check();
  await group("Who was harmed or affected?").getByLabel("Me", { exact: true }).check();
  await group("role of each person harmed or affected").getByLabel("Participant in that session").check();
  await group("role of each other person involved").getByLabel("Host or co-host").check();
  await group("Has anyone tried to resolve it?").getByLabel("No", { exact: true }).check();
  await group("Has it been resolved?").getByLabel("No", { exact: true }).check();
  await group("What would you like to happen next?").getByLabel("I'd like to talk with the Organizing Team").check();
  // Screenshots go by email, since the form takes no attachments and admins can't see private chats.
  await expect(page.getByLabel("Is there a recording, chat log, screenshot")).toHaveAccessibleDescription(
    /email screenshots to team@limicon\.org.*Admins can't see private chats/,
  );
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Thank you. Your report was sent." })).toBeVisible();
  await expect(page.getByText("To send screenshots")).toContainText("team@limicon.org");

  // Members can't open the console's page.
  await page.goto("/admin/incidents");
  await expect(page.getByRole("heading", { name: "Incident reports" })).toHaveCount(0);
  await expect(page.getByText(what)).toHaveCount(0);

  await adminPage.goto("/members");
  await adminPage.locator("html[data-hydrated]").waitFor();
  await adminPage.getByRole("button", { name: /^Notifications, \d+ new$/ }).click();
  const notification = adminPage.getByRole("link", { name: /Ada Member sent an incident report/ }).first();
  await expect(notification).toContainText("Not addressed yet");
  await expect(notification).not.toContainText(what);
  await notification.click();

  const report = adminPage.getByRole("listitem").filter({ hasText: what });
  for (const text of ["Ada Member", "Phone: 555 0100", "Jan 2, 2026, 3:30", "Deliberate intimidation", "Other: Something new", "Participant in that session", "Host or co-host of that session"]) {
    await expect(report).toContainText(text);
  }
  await report.getByLabel("How was it addressed?").fill("Spoke with everyone");
  await report.getByLabel("This has been addressed").check();
  await report.getByRole("button", { name: "Save" }).click();

  await expect(report).toContainText("Addressed by Lin Admin");
  await expect(report).toContainText("Spoke with everyone");
  await report.getByText("Read the report").click();
  await expect(report.getByText(what)).toBeVisible();
  await adminContext.close();
});

test("the incident report fits a phone", async ({ page, request }) => {
  const member = newEmail();
  await signIn(page, request, member);
  await giveTicket(member);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/members/incident");
  await expect(page.getByRole("button", { name: "Send report" })).toBeVisible();
  expect(await page.evaluate<number>("document.documentElement.scrollWidth")).toBeLessThanOrEqual(375);
});

test("a reporter tags an admin and hides the report from them, while other admins still see it", async ({ page, request, browser }) => {
  // Three people sign in.
  test.slow();
  const member = newEmail();
  const [lin, mae] = [newEmail(), newEmail()];
  await signIn(page, request, member);
  await giveTicket(member);
  // Unique, so other runs' people never match these names. Tag suggestions match first names.
  const run = crypto.randomUUID().slice(0, 8);
  const linName = `Lin${run} Admin`;
  await setName(member, "Ada", `Reporter${run}`);
  const admins = [];
  for (const [email, first] of [[lin, `Lin${run}`], [mae, `Mae${run}`]] as const) {
    const context = await browser.newContext();
    const adminPage = await context.newPage();
    await signIn(adminPage, request, email);
    await setName(email, first, "Admin");
    await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${email}`);
    admins.push({ context, page: adminPage });
  }
  const what = `Something about an admin ${crypto.randomUUID()}`;

  await page.goto("/members/incident");
  await page.locator("html[data-hydrated]").waitFor();
  const group = (name: string) => page.getByRole("group", { name });
  await group("How should we follow up").getByLabel("Email").check();
  await page.getByLabel("Date of the incident").fill("2026-01-02");
  await group("Where did it happen?").getByLabel("During a session").check();
  await group("What kind of incident").getByLabel("Deliberate intimidation").check();
  await group("Who was harmed or affected?").getByLabel("Me", { exact: true }).check();
  await group("role of each person harmed or affected").getByLabel("Participant in that session").check();
  await group("role of each other person involved").getByLabel("Host or co-host").check();
  await page.getByRole("textbox", { name: "What happened?", exact: true }).fill(what);
  await group("Has anyone tried to resolve it?").getByLabel("No", { exact: true }).check();
  await group("Has it been resolved?").getByLabel("No", { exact: true }).check();
  await group("What would you like to happen next?").getByLabel("I'd like to talk with the Organizing Team").check();

  // Hiding it needs someone tagged.
  await page.getByLabel("Hide this report from the people I've tagged").check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("Tag the people to hide it from")).toBeVisible();

  const others = page.getByLabel("Names of anyone else involved");
  await others.pressSequentially(`The host, @Lin${run}`);
  await page.getByRole("option", { name: linName }).click();
  await expect(others).toHaveValue(`The host, @${linName} `);
  await page.getByLabel("Hide this report from the people I've tagged").check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("heading", { name: "Thank you. Your report was sent." })).toBeVisible();

  // Mae is told, and sees who it's hidden from, with the tag linked.
  const [linPage, maePage] = [admins[0]!.page, admins[1]!.page];
  await maePage.goto("/admin/incidents");
  const report = maePage.getByRole("listitem").filter({ hasText: what });
  await expect(report).toContainText("Private");
  await expect(report).toContainText(`Hidden from ${linName}`);
  await expect(report.getByRole("link", { name: `@${linName}` })).toBeVisible();
  await maePage.goto("/members");
  await maePage.locator("html[data-hydrated]").waitFor();
  await maePage.getByRole("button", { name: /^Notifications, \d+ new$/ }).click();
  await expect(maePage.getByRole("link", { name: new RegExp(`Ada Reporter${run} sent an incident report`) })).toBeVisible();
  await maePage.goto("/admin/archive?kind=incident_reports");
  await expect(maePage.getByText(`from Ada Reporter${run}`).first()).toBeVisible();

  // Lin isn't, and can't find it in the console or the Archive.
  await linPage.goto("/admin/incidents");
  await expect(linPage.getByRole("heading", { name: "Incident reports" })).toBeVisible();
  await expect(linPage.getByText(what)).toHaveCount(0);
  await linPage.goto("/admin/archive?kind=incident_reports");
  await expect(linPage.getByRole("heading", { name: "Archive" })).toBeVisible();
  await expect(linPage.getByText(`from Ada Reporter${run}`)).toHaveCount(0);
  await linPage.goto("/members");
  await linPage.locator("html[data-hydrated]").waitFor();
  await expect(linPage.getByRole("button", { name: /^Notifications, \d+ new$/ })).toHaveCount(0);
  for (const { context } of admins) await context.close();
});
