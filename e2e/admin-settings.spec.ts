import { expect, test } from "@playwright/test";

import { newEmail, signIn, withDb } from "./support";

test("an admin chooses what they're emailed about, or schedules updates at up to ten times a day", async ({ page, request }) => {
  const admin = newEmail();
  await signIn(page, request, admin);
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${admin}
  `);
  await page.goto("/admin");
  const menu = page.getByRole("navigation", { name: "Admin" });
  await expect(menu.getByRole("link", { name: "Limicon Events", exact: true })).toBeVisible();
  await menu.getByRole("link", { name: "Settings", exact: true }).click();
  await page.locator("html[data-hydrated]").waitFor();

  const assigned = page.getByRole("checkbox", { name: "Someone gives me a task: email" });
  await expect(assigned).not.toBeChecked();
  await assigned.check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Saved your notifications.");

  // Scheduling starts with one time, and takes more up to ten.
  await page.getByRole("radio", { name: /Scheduled updates/ }).check();
  await expect(assigned).toBeHidden();
  await expect(page.getByLabel(/^Time \d+$/)).toHaveCount(1);
  for (let i = 0; i < 9; i++) await page.getByRole("button", { name: "+ Add another time" }).click();
  await expect(page.getByLabel(/^Time \d+$/)).toHaveCount(10);
  await expect(page.getByRole("button", { name: "+ Add another time" })).toHaveCount(0);
  for (let i = 10; i > 2; i--) await page.getByRole("button", { name: `Remove time ${i}`, exact: true }).click();
  await page.getByLabel("Time 2", { exact: true }).fill("17:30");
  // "Saved" is still showing from before, so wait for this save itself.
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/admin/settings"));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).ok()).toBe(true);

  await page.reload();
  await page.locator("html[data-hydrated]").waitFor();
  await expect(page.getByLabel("Time 1", { exact: true })).toHaveValue("09:00");
  await expect(page.getByLabel("Time 2", { exact: true })).toHaveValue("17:30");
  // Switching back finds the earlier choice.
  await page.getByRole("radio", { name: /An email each time/ }).check();
  await expect(assigned).toBeChecked();
});
