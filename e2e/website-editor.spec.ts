import { expect, test } from "@playwright/test";

import { newEmail, signIn, withDb } from "./support";

test("an admin builds a free layout, which autosaves as a draft until it's published", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${email}
  `);
  const title = `Free layout ${crypto.randomUUID().slice(0, 8)}`;
  const slug = title.toLowerCase().replace(/ /g, "-");

  // A new page with a free layout section, published.
  await page.goto("/admin/website/new");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Published: anyone can see this page once you publish").check();
  await page.getByRole("button", { name: "+ Add section" }).first().click();
  await page.getByRole("button", { name: /^Free layout/ }).click();
  await expect(page.locator(".cv-el")).toHaveCount(2);
  await page.getByRole("button", { name: "Publish" }).click();
  // Once saved, the page goes on being edited on the site itself.
  await expect(page).toHaveURL(`/${slug}?edit=1`);
  await page.goto(`/${slug}`);
  await expect(page.getByText("Your headline")).toBeVisible();

  // Writing in a text box saves a draft, which the editor reopens and visitors don't see.
  await page.goto(`/${slug}?edit=1`);
  await page.locator("html[data-hydrated]").waitFor();
  await page.locator(".cv-el", { hasText: "Double-click to write. Drag to move." }).dblclick();
  const box = page.getByRole("textbox", { name: "Text box" });
  await expect(box).toBeFocused();
  await page.keyboard.type(" Gather by the water.");
  await expect(page.getByRole("status").filter({ hasText: /^Draft saved/ })).toBeVisible();
  await page.reload();
  await expect(page.getByText("This opened on unpublished changes")).toBeVisible();
  await expect(page.getByText("Gather by the water.")).toBeVisible();
  await page.goto(`/${slug}`);
  await expect(page.getByText("Your headline")).toBeVisible();
  await expect(page.getByText("Gather by the water.")).toHaveCount(0);

  // Undo takes the step back; publishing shows the page as it stands.
  await page.goto(`/${slug}?edit=1`);
  await page.locator("html[data-hydrated]").waitFor();
  // The free layout's Add bar floats over it once the pointer is on it.
  await page.locator(".cv").first().hover();
  await page.getByRole("button", { name: "Box", exact: true }).click();
  await expect(page.locator(".cv-el")).toHaveCount(3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator(".cv-el")).toHaveCount(2);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Saved. This is what visitors see now.")).toBeVisible();
  await expect(page.getByText("Gather by the water.")).toBeVisible();
  await expect(page.locator(".cv-el")).toHaveCount(2);
});
