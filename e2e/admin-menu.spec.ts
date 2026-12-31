import { expect, test } from "@playwright/test";

import { newEmail, signIn, withDb } from "./support";

test("the console's side menu shows whole without scrolling, with Forms' list open too", async ({ page, request }) => {
  const admin = newEmail();
  await signIn(page, request, admin);
  // An admin on the Organizing Team sees every item.
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission, teams) select id, 'full', '{organizing}' from auth.users where email = ${admin}
  `);
  await page.goto("/admin");
  await page.locator("html[data-hydrated]").waitFor();
  const side = page.locator("aside.adm-side");
  const arrow = side.getByRole("button", { name: "Show each form" });
  const forms = side.getByRole("list", { name: "Each form" });

  for (const open of [false, true]) {
    if (open) await arrow.click();
    for (const height of [600, 660, 720, 900, 1080]) {
      await page.setViewportSize({ width: 1280, height });
      const lowest = await side.evaluate((el) => Math.max(...[...el.querySelectorAll("a, button")].map((item) => item.getBoundingClientRect().bottom)));
      expect(lowest, `the lowest item in a window ${height} tall`).toBeLessThanOrEqual(height);
      // No item runs into the next, or into the foot.
      const tops = await side.evaluate((el) => [...el.querySelectorAll(".adm-menu-item"), el.querySelector("[title*='@']")!].map((item) => item.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })));
      tops.slice(1).forEach(({ top }, i) => expect(top).toBeGreaterThanOrEqual(tops[i].bottom - 0.5));
      if (open) {
        expect(await forms.evaluate((el) => el.scrollHeight - el.clientHeight), `Forms' list in a window ${height} tall`).toBeLessThanOrEqual(0);
        await expect(forms.getByRole("link").first()).toBeInViewport({ ratio: 1 });
      }
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/after-${open}-${height}.png`, clip: { x: 0, y: 0, width: 640, height } });
    }
  }

  await page.keyboard.press("Escape");
  await expect(forms).toBeHidden();
  await expect(arrow).toBeFocused();
  await arrow.click();
  await forms.getByRole("link", { name: "Reported posts" }).click();
  await expect(page).toHaveURL(/\/admin\/reports$/);
  await expect(forms).toBeHidden();
});
