import { expect, test } from "@playwright/test";

import { newEmail, signIn } from "./support";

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
