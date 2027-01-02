import { expect, test, type Locator, type Page } from "@playwright/test";

import { giveTicket, newEmail, openHostForm, publishSession, setName, signIn, withDb } from "./support";

const mainMenu = (page: Page) => page.getByRole("navigation", { name: "Main" });

test("a visitor who chooses Members is told a ticket is needed", async ({ page }) => {
  await page.goto("/");
  // Before React takes over, the link opens the Members-only page instead of the pop-up.
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await mainMenu(page).getByRole("link", { name: "Members" }).click();

  const dialog = page.getByRole("dialog", { name: "The Members area is for ticket holders" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Get a ticket" })).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Already have a ticket? Sign in" })).toBeVisible();
  await expect(page).toHaveURL("/");

  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
});

test("a members-only address shows the same message to a visitor", async ({ page }) => {
  await page.goto("/members/schedule");

  await expect(page).toHaveURL("/members-only");
  await expect(page.getByRole("heading", { name: "The Members area is for ticket holders" })).toBeVisible();
});

test("an account opens the Members area once it has a ticket", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await page.goto("/tickets");

  // Without a ticket: the pop-up, with no sign-in link since the account is signed in.
  await mainMenu(page).getByRole("link", { name: "Members" }).click();
  const dialog = page.getByRole("dialog", { name: "The Members area is for ticket holders" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("link", { name: /Sign in/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();

  // The public menu never lists the Members area's own sections.
  await expect(mainMenu(page).getByRole("link", { name: "Schedule" })).toHaveCount(0);

  await giveTicket(email);
  await openHostForm();
  await page.reload();
  await mainMenu(page).getByRole("link", { name: "Members" }).click();

  await expect(page).toHaveURL("/members");
  await expect(page.getByRole("heading", { level: 1, name: /^Welcome to Limicon \d{4}$/ })).toBeVisible();
  const membersMenu = page.getByRole("navigation", { name: "Members" });
  for (const section of ["Announcements", "Schedule", "Host a session", "Discussions"]) {
    await expect(membersMenu.getByRole("link", { name: section })).toBeVisible();
  }
});

test("a member who chooses Immersive walks through doorways, and finds every page in the menu", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await page.request.post("/members/experience", { form: { experience: "immersive" } });

  await page.goto("/members");
  const doorways = page.getByRole("navigation", { name: "Doorways" });
  await expect(page.getByRole("region", { name: "Your dashboard" }).getByRole("heading", { name: "Limicon Announcements" })).toBeVisible();
  // Its fonts are Dreamy's: Kalnia headings over DM Sans.
  await expect(page.getByRole("heading", { name: "Limicon Announcements" })).toHaveCSS("font-family", /^"Kalnia Variable"/);
  await expect(page.getByRole("region", { name: "Your dashboard" })).toHaveCSS("font-family", /^"DM Sans Variable"/);
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await doorways.getByRole("link", { name: /^Schedule/ }).click();
  await expect(page).toHaveURL("/members/schedule");

  await page.getByText("Doorways", { exact: true }).click();
  await page.getByRole("navigation", { name: "Members" }).getByRole("link", { name: "Content" }).click();
  await expect(page).toHaveURL("/members/content");
  await expect(page.getByRole("navigation", { name: "Members" })).toBeHidden();

  await page.getByRole("link", { name: "← Members home" }).click();
  await expect(page).toHaveURL("/members");
  await expect(doorways.getByRole("link", { name: /^Community Discussions/ })).toBeVisible();

  // Content has a doorway; Members is in the picture menu instead. Only admins get an Admin button.
  const picture = page.getByRole("button", { name: /^Your account/ });
  await expect(doorways.getByRole("link", { name: /^All members/ })).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await picture.click();
  for (const name of ["Contact", "Share Limicon"]) await expect(page.getByRole("banner").getByRole("button", { name })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Members", exact: true }).click();
  await expect(page).toHaveURL("/members/people");

  // Here the Doorways menu lists them, so the picture menu doesn't.
  await picture.click();
  await expect(page.getByRole("banner").getByRole("link", { name: "View Profile" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Members", exact: true })).toHaveCount(0);
});

test("nothing is in both the side menu and the picture menu", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await page.request.post("/members/experience", { form: { experience: "simple" } });
  await page.goto("/members/people");
  await page.getByRole("button", { name: /^Your account/ }).click();

  const items = async (list: Locator) => (await list.locator("a, button").allInnerTexts()).map((text) => text.trim());
  const side = await items(page.getByRole("navigation", { name: "Members" }));
  const picture = await items(page.getByRole("list").filter({ has: page.getByRole("link", { name: "View Profile" }) }));
  expect(side).toContain("Contact");
  expect(picture).toContain("Sign out");
  expect(picture.filter((item) => side.includes(item))).toEqual([]);
});

test("an admin in Immersive opens the console from the top bar", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission)
    select id, 'full' from auth.users where email = ${email}
  `);
  await page.request.post("/members/experience", { form: { experience: "immersive" } });

  await page.goto("/members");
  await page.getByRole("banner").getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page).toHaveURL(/\/admin/);
});

test("on phones, the way back to the public website stays beside the bell", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", "Lovelace");
  // Phones show Dreamy in place of Immersive.
  for (const experience of ["simple", "dreamy"]) {
    await page.request.post("/members/experience", { form: { experience } });
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto("/members/community");
      await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
      const header = page.getByRole("banner");
      const site = (await header.getByRole("link", { name: "Limicon public website" }).boundingBox())!;
      const bell = (await header.locator("[data-tour=bell]").boundingBox())!;
      const picture = (await header.locator("[data-tour=profile]").boundingBox())!;
      if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/bar-${experience}-${width}.png`, clip: { x: 0, y: 0, width, height: 260 } });
      expect.soft(Math.abs(site.y + site.height / 2 - bell.y - bell.height / 2), `${experience} at ${width}: one row`).toBeLessThan(4);
      expect.soft(bell.x - site.x - site.width, `${experience} at ${width}: beside the bell`).toBeGreaterThanOrEqual(0);
      expect.soft(site.x, `${experience} at ${width}: on screen`).toBeGreaterThanOrEqual(0);
      expect.soft(picture.x + picture.width, `${experience} at ${width}: room for the rest`).toBeLessThanOrEqual(width);
    }
  }
  await page.getByRole("link", { name: "Limicon public website" }).filter({ visible: true }).click();
  await expect(page).toHaveURL("/");
});

test("on phones, the console's menu is behind ☰, in the same order as on a computer", async ({ page, request }) => {
  const lin = newEmail();
  await signIn(page, request, lin);
  await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission, teams) select id, 'full', '{organizing}' from auth.users where email = ${lin}`);
  const menu = page.getByRole("navigation", { name: "Admin" });
  const labels = async () => (await menu.getByRole("link").allInnerTexts()).map((text) => text.replace(/\s*\d.*$/s, "").trim());
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto("/admin/tasks");
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/admin-wide.png` });
  const wide = await labels();
  expect(wide.slice(0, 2)).toEqual(["Urgent", "Calendar"]);

  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await expect(menu).toBeHidden();
    const bar = page.getByRole("banner");
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/admin-${width}.png` });
    const button = bar.locator("summary");
    const boxes = await Promise.all([bar.getByRole("link", { name: "Limicon public website" }), bar.getByRole("link", { name: "Members area" }), button].map((item) => item.boundingBox()));
    expect(boxes.map((box) => box!.x), "website, Members, then ☰").toEqual(boxes.map((box) => box!.x).sort((a, b) => a - b));
    expect(boxes[2]!.x + boxes[2]!.width).toBeLessThanOrEqual(width);
    expect(await bar.locator(".mem-wordmark").evaluate((e) => e.scrollWidth <= e.clientWidth), `the name fits at ${width}`).toBe(true);
    await button.click();
    await expect(menu).toBeVisible();
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/admin-${width}-open.png` });
    expect(await labels()).toEqual(wide);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
  await page.getByRole("banner").locator("summary").click();
  await menu.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL("/admin/settings");
  await expect(menu).toBeHidden();
  await page.getByRole("banner").getByRole("link", { name: "Members area" }).click();
  await expect(page).toHaveURL("/members");
});

test("the dashboard opens a session from its card, and takes suggestions for a co-creation meeting", async ({ page, request }) => {
  const [email, host] = [newEmail(), newEmail()];
  await signIn(page, request, host);
  await giveTicket(host);
  await signIn(page, request, email);
  await giveTicket(email);
  const title = `On now ${crypto.randomUUID().slice(0, 8)}`;
  // Longest under way, so it's listed first whatever other tests have on.
  const id = await publishSession({ hostEmail: host, title, startsAt: new Date(Date.now() - 50 * 60_000).toISOString(), minutes: 90, timeZone: "UTC" });

  await page.goto("/members");
  const now = page.getByRole("region", { name: "What’s happening at Limicon right now?" });
  await now.getByRole("link", { name: title }).click();
  await expect(page).toHaveURL(`/members/schedule/${id}`);

  await page.goto("/members");
  await page.getByRole("button", { name: "Submit suggestions" }).click();
  const box = page.getByRole("dialog", { name: "Co-Creation Meeting Input" });
  await expect(box).toContainText("The Organizing Team will see your name");
  await box.getByLabel("Your suggestions").fill("More dancing");
  await box.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(box).toContainText("Thank you.");
  await box.getByRole("button", { name: "Close" }).click();
  await expect(box).toBeHidden();
});

test("what's happening right now sits beside the announcements on a computer, and right under them on a phone", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  const box = async (name: string) => (await page.getByRole("region", { name, exact: true }).boundingBox())!;
  const boxes = async () => ({
    news: await box("Limicon Announcements"),
    since: await box("What has happened since I last checked?"),
    now: await box("What’s happening at Limicon right now?"),
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/members");
  const wide = await boxes();
  expect(wide.now.y).toBeCloseTo(wide.news.y, 0);
  expect(wide.now.x).toBeGreaterThan(wide.news.x + wide.news.width);
  expect(wide.now.width).toBeCloseTo(wide.news.width, 0);
  expect(wide.since.y).toBeGreaterThan(wide.news.y + wide.news.height);
  expect(wide.since.width).toBeGreaterThan(wide.news.width * 2);

  await page.setViewportSize({ width: 375, height: 812 });
  const phone = await boxes();
  expect(phone.now.y).toBeGreaterThan(phone.news.y + phone.news.height);
  expect(phone.since.y).toBeGreaterThan(phone.now.y + phone.now.height);
  expect(phone.now.width).toBeCloseTo(phone.news.width, 0);
});
