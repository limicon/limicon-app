import { expect, test } from "@playwright/test";

import { newEmail, signIn, signInLink } from "./support";

test("a visitor signs in with an emailed link and lands on registration", async ({ page, request }) => {
  const email = newEmail();

  await signIn(page, request, email);

  // A new account has no ticket, so it lands on registration, and the menu has no Sign in.
  await expect(page).toHaveURL("/tickets");
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Your account" })).toHaveCount(0);

  // Signing in again goes to the same place.
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/tickets");

  // The X leaves registration for the home page; the footer elsewhere has Sign out.
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("link", { name: "Leave registration and go to the home page" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/about");
  await page.getByRole("contentinfo").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("an emailed link survives a mail scanner's fetch and works in another browser", async ({ page, request, browser }) => {
  const email = newEmail();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check Your Email" })).toBeVisible({ timeout: 15_000 });
  const link = await signInLink(request, email);

  // A scanner fetches the link without running its script.
  const scan = await request.get(link);
  expect(scan.status()).toBe(200);
  expect(scan.headers()["cache-control"]).toBe("no-store");

  // A browser that never asked for the link, such as the phone the email was opened on.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link);
  await expect(otherPage).toHaveURL(/\/tickets$/);
  // Signed in, so the sign-in page sends it on.
  await otherPage.goto("/sign-in");
  await expect(otherPage).toHaveURL(/\/tickets$/);
  await other.close();
});

test("a used link sends the visitor back to sign in", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  const link = await signInLink(request, email);

  await page.context().clearCookies();
  await page.goto(link);
  await expect(page).toHaveURL(/\/sign-in\?error=link$/);
  await expect(page.getByRole("alert")).toContainText("That sign-in link didn't work");
});
