import { expect, test } from "@playwright/test";

import { newEmail, openHostForm, publishSession, setName, signIn, withDb } from "./support";

// These share a clear day, and the set-up below removes any earlier events.
test.describe.configure({ mode: "default" });

/** A clear day far enough ahead that nobody else's test uses it. */
const DAY = `20${60 + Math.floor(Math.random() * 40)}-05-12`;

// A run that stops partway leaves its events in the local database, where they'd show on the day and
// change its link's label ("Open Sunday, May 12, 1 on it").
test.beforeAll(async () => {
  await withDb((sql) => sql`delete from public.admin_events where title ~ '^Check-in [0-9a-f]{8}$'`);
});

test("the Organizing Team plans a meeting beside Limicon's calendar, and it shows on a guest's My Schedule", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  const tag = crypto.randomUUID().slice(0, 8);
  await setName(ada, "Ada", `Zq${tag}`);
  await openHostForm();
  await withDb(async (sql) => {
    await sql`insert into public.admin_permissions (profile_id, permission, teams) select id, 'full', '{organizing,tech}' from auth.users where email = ${ada}`;
    await sql`update public.profiles set time_zone = 'America/Toronto' where id = (select id from auth.users where email = ${ada})`;
  });
  // Ada hosts it, so it's on her own schedule too.
  await publishSession({ hostEmail: ada, title: `Opening ${tag}`, startsAt: `${DAY}T14:00:00Z`, minutes: 60, timeZone: "America/Toronto" });

  await page.goto(`/admin/schedule?date=${DAY}`);
  await page.locator("html[data-hydrated]").waitFor();
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Calendar" })).toBeVisible();
  // Limicon's and Liminal's calendars start unticked, until someone ticks them.
  const limicon = page.getByRole("checkbox", { name: "Limicon Calendar" });
  await expect(limicon).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Liminal Calendar" })).not.toBeChecked();

  // Clicking a date asks for a time; clicking a time on the day fills both in.
  await page.getByRole("button", { name: /^Add an event on .*May 12$/ }).click({ position: { x: 60, y: 60 } });
  await expect(page.getByRole("dialog", { name: "New event" }).getByLabel("Date")).toHaveValue(DAY);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: /^Open .*May 12$/ }).click();
  await page.getByRole("button", { name: "Add an event at 10:30 AM" }).click();

  const dialog = page.getByRole("dialog", { name: "New event" });
  await expect(dialog.getByLabel("Starts")).toHaveValue("10:30");
  await dialog.getByLabel("Title").fill(`Check-in ${tag}`);
  await dialog.getByLabel("Lasts").selectOption("45");
  // Ada hosts a session then, which the form says before saving.
  await expect(dialog.getByText(`You're already booked then: Opening ${tag}`)).toBeVisible();
  // Ada is a guest from the start; the team comes by the name people use for it.
  await expect(dialog.getByRole("list", { name: "Guests" })).toContainText(`Ada Zq${tag}`);
  await dialog.getByRole("button", { name: `Remove Ada Zq${tag}` }).click();
  await dialog.getByRole("combobox", { name: "Guests" }).fill("tech team");
  await dialog.getByRole("option", { name: /Tech Team/ }).click();
  await dialog.getByLabel("Video link").fill("zoom.us/j/123");
  await dialog.getByLabel("Description").fill("Bring the list");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  const meeting = page.getByRole("button", { name: new RegExp(`^Organizing Team: Check-in ${tag}, 10:30 – 11:15 AM`) });
  await expect(meeting).toBeVisible();

  // Limicon's calendar comes up beside it, and stays on the way to another day and back.
  await expect(page.getByText(`Opening ${tag}`)).toHaveCount(0);
  await limicon.check();
  await expect(page.getByRole("link", { name: new RegExp(`^Limicon Calendar: Opening ${tag}`) })).toBeVisible();
  await page.getByRole("region", { name: "Choose a date" }).getByRole("link", { name: /May 13(, has events)?$/ }).click();
  await expect(meeting).toHaveCount(0);
  await expect(limicon).toBeChecked();
  await page.getByRole("region", { name: "Choose a date" }).getByRole("link", { name: /May 12, has events$/ }).click();

  // Left ticked, it's ticked on the next visit too.
  await page.goto("/admin/schedule");
  await page.locator("html[data-hydrated]").waitFor();
  await expect(limicon).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Liminal Calendar" })).not.toBeChecked();
  await page.goto(`/admin/schedule?view=day&date=${DAY}`);
  await page.locator("html[data-hydrated]").waitFor();

  // Changing it.
  await meeting.click();
  const details = page.getByRole("dialog", { name: `Check-in ${tag}` });
  await expect(details.getByRole("link", { name: "Join" })).toHaveAttribute("href", "https://zoom.us/j/123");
  await expect(details).toContainText("Bring the list");
  await expect(details).toContainText(`Double booked: Opening ${tag}`);
  await details.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog", { name: "Edit event" }).getByLabel("Starts").fill("10:15");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^Organizing Team: Check-in ${tag}, 10:15 – 11:00 AM`) })).toBeVisible();

  // Through the team, it's on Ada's My Schedule, with the session it clashes with.
  await page.goto(`/members/schedule?view=mine&layout=list`);
  const card = page.getByRole("article", { name: `Check-in ${tag}` });
  await expect(card).toContainText("Organizing Team event");
  await expect(card).toContainText(`Double booked: Opening ${tag}`);
  await expect(page.getByRole("article", { name: `Opening ${tag}` })).toContainText(`Double booked: Check-in ${tag}`);
  await page.goto("/members/schedule?layout=list");
  await expect(page.getByRole("article", { name: `Opening ${tag}` })).toBeVisible();
  // The meeting isn't on Limicon's own schedule, only in the warning on the session it clashes with.
  await expect(page.getByRole("article", { name: `Check-in ${tag}` })).toHaveCount(0);
  await expect(page.getByRole("article", { name: `Opening ${tag}` })).toContainText(`Double booked: Check-in ${tag}`);

  // The session's own page says so too.
  await page.getByRole("link", { name: `Opening ${tag}` }).click();
  await expect(page.getByText(`Double booked: Check-in ${tag}`)).toBeVisible();
  await withDb(async (sql) => {
    await sql`delete from public.admin_events where title = ${`Check-in ${tag}`}`;
    await sql`delete from public.sessions where title = ${`Opening ${tag}`}`;
  });
});

test("a weekly meeting can lose one date or all of them, and the Tech Team can't open the calendar", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  const tag = crypto.randomUUID().slice(0, 8);
  await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission, teams) select id, 'full', '{organizing}' from auth.users where email = ${ada}`);

  const weekLater = `${DAY.slice(0, 8)}19`;
  await page.goto(`/admin/schedule?view=day&date=${DAY}`);
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "Add an event at 10:30 AM" }).click();
  await page.getByLabel("Title").fill(`Check-in ${tag}`);
  await page.getByLabel("Repeats").selectOption("weekly");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(`/admin/schedule?view=day&date=${weekLater}`);
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: new RegExp(`Check-in ${tag}`) }).click();
  await expect(page.getByRole("dialog")).toContainText("Every week on ");
  page.once("dialog", (ask) => ask.accept());
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`Check-in ${tag}`) })).toHaveCount(0);

  // Deleting every date asks first.
  await page.goto(`/admin/schedule?view=day&date=${DAY}`);
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: new RegExp(`Check-in ${tag}`) }).click();
  await page.getByLabel("Which dates to delete").selectOption("all");
  page.once("dialog", (ask) => ask.accept());
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`Check-in ${tag}`) })).toHaveCount(0);

  // The Tech Team has no menu item, and the addresses refuse them.
  await withDb((sql) => sql`update public.admin_permissions set teams = '{tech}' where profile_id = (select id from auth.users where email = ${ada})`);
  for (const path of ["", "/mine", "/busy"]) expect((await page.request.get(`/admin/schedule${path}`)).status()).toBe(403);
  await page.goto("/admin/tasks");
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Calendar" })).toHaveCount(0);
});
