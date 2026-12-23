import { expect, test, type Page } from "@playwright/test";

import { giveTicket, newEmail, openHostForm, signIn, withDb } from "./support";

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
  for (const section of ["Updates", "Schedule", "Host a session", "Discussions"]) {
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
  await expect(page.getByRole("region", { name: "Your dashboard" }).getByRole("heading", { name: "Limicon Updates" })).toBeVisible();
  // Its fonts are Dreamy's: Kalnia headings over DM Sans.
  await expect(page.getByRole("heading", { name: "Limicon Updates" })).toHaveCSS("font-family", /^"Kalnia Variable"/);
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
  await expect(doorways.getByRole("link", { name: /^All members/ })).toHaveCount(0);
  await expect(page.getByRole("banner").getByRole("link", { name: "Admin", exact: true })).toHaveCount(0);
  await doorways.getByRole("link", { name: /^Content/ }).click();
  await expect(page).toHaveURL("/members/content");
  await page.getByRole("button", { name: /^Your account/ }).click();
  await page.getByRole("banner").getByRole("link", { name: "Members", exact: true }).click();
  await expect(page).toHaveURL("/members/people");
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
