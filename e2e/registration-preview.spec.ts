import { expect, test, type Page } from "@playwright/test";

import { newEmail, signIn, withDb } from "./support";

const PREVIEW = "/admin/limicon/registration";
const step = (page: Page) => page.getByRole("combobox", { name: "Step" });
const version = (page: Page) => page.getByRole("combobox", { name: "What this person sees" });

test.beforeEach(async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${email}`);
});

test("an admin goes through registration without typing anything, and nothing is sent", async ({ page }) => {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && !request.url().endsWith("/api/events")) posts.push(request.url());
  });
  await page.goto(PREVIEW);
  await page.locator("html[data-hydrated]").waitFor();
  await expect(step(page)).toHaveValue("contact");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(step(page)).toHaveValue("questions");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(step(page)).toHaveValue("tickets");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await expect(page.getByRole("heading", { name: "Connect Your Email Address" })).toBeVisible();
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible();
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to the Members area" })).toBeVisible();

  // The bubbles go to any step, and the menu to what other people see there.
  await page.getByRole("navigation", { name: "Registration steps" }).getByRole("button", { name: "Tickets" }).click();
  await version(page).selectOption({ label: "Something left out" });
  await expect(page.getByText("Choose a ticket.", { exact: true })).toBeVisible();

  // The question that shows only once there are returning members can be seen, and followed, here.
  await step(page).selectOption("start");
  await page.getByRole("link", { name: "I'm a returning member" }).click();
  await expect(version(page)).toHaveValue("returning");
  expect(new URL(page.url()).pathname).toBe(PREVIEW);
  expect(posts).toEqual([]);
});

test("the page follows the wording as it's typed, and leaving without saving asks first", async ({ page }) => {
  await page.goto(`${PREVIEW}?step=thanks`);
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "Edit wording" }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Hooray!");
  await expect(page.getByRole("heading", { name: "Hooray!" })).toBeVisible();

  // Choosing a text another person sees shows their page, and the edit waits.
  await page.getByRole("textbox", { name: "Message if they paid a second time" }).click();
  await expect(version(page)).toHaveValue("again");
  await expect(page.getByRole("status").filter({ hasText: "Not saved yet" })).toBeVisible();

  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "← Tickets" }).click();
  expect(new URL(page.url()).pathname).toBe(PREVIEW);
  await version(page).selectOption({ label: "Just paid" });
  await page.getByRole("button", { name: "Use the original for “Title”" }).click();
  await expect(page.getByRole("heading", { name: "Thank You!" })).toBeVisible();
  await page.getByRole("link", { name: "← Tickets" }).click();
  await expect(page).toHaveURL(/\/tickets#registration$/);
});

test("Edit on a real registration page opens its wording, and the way back keeps what was typed", async ({ page }) => {
  await page.goto("/tickets");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByLabel("City").fill("Toronto");
  await page.getByRole("link", { name: "Edit this page" }).click();
  await expect(step(page)).toHaveValue("contact");
  await expect(page.getByRole("region", { name: "Edit wording" })).toBeVisible();
  await page.getByRole("link", { name: "← Registration" }).click();
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(page.getByLabel("City")).toHaveValue("Toronto");

  // The Website page lists it with the site's other pages.
  await page.goto("/admin/website");
  await page.getByRole("link", { name: "Edit Registration" }).click();
  await expect(page.getByRole("region", { name: "Edit wording" })).toBeVisible();
  await expect(page.getByRole("link", { name: "← Website" })).toBeVisible();
});
