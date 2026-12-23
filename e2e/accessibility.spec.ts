import { expect, test, type Page } from "@playwright/test";

import { giveTicket, openHostForm, signIn, withDb } from "./support";

/** What every page needs for screen readers, keyboards and small or zoomed-in screens. */
async function expectAccessible(page: Page, path: string) {
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(path);
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await expect(page, `${path} opens`).toHaveURL(path);
  await expect(page.locator("main"), `${path} has one main area`).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 }), `${path} has one main heading`).toHaveCount(1);

  const levels = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((all) =>
    all.filter((h) => h.checkVisibility({ visibilityProperty: true })).map((h) => `${h.tagName} ${h.textContent}`));
  const skipped = levels.filter((h, i) => i > 0 && Number(h[1]) > Number(levels[i - 1]![1]) + 1);
  expect(skipped, `${path} skips no heading level`).toEqual([]);

  // Tab's first stop goes past the menu to the page itself.
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip, `${path} starts with the skip link`).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page.locator("main"), `${path} skips to its content`).toBeFocused();
  await page.keyboard.press("Tab");
  const before = await page.evaluate(() => {
    const at = document.activeElement!;
    return at !== document.body && !!(document.querySelector("main")!.compareDocumentPosition(at) & Node.DOCUMENT_POSITION_PRECEDING);
  });
  expect(before, `${path} carries on past the menu`).toBe(false);

  // 320px is also a 1280px window zoomed to 400%.
  await page.setViewportSize({ width: 320, height: 640 });
  const wide = await page.evaluate(async () => {
    // The page's own fonts can be wider than the ones shown while they load.
    await document.fonts.ready;
    if (document.documentElement.scrollWidth <= innerWidth) return [];
    return [`${document.documentElement.scrollWidth}px wide`, ...[...document.querySelectorAll("main *")].filter((e) => e.scrollWidth > e.clientWidth && e.clientWidth > 0)
      .map((e) => `${e.tagName}.${e.getAttribute("class")} ${e.scrollWidth}px in ${e.clientWidth}px`)];
  });
  expect(wide, `${path} fits a narrow screen`).toEqual([]);
}

// Each test visits many pages, so it gets three times the usual time.
test.slow();

test("the public pages work with a keyboard, a screen reader and a narrow screen", async ({ page }) => {
  for (const path of ["/", "/about", "/faq", "/accessibility", "/privacy", "/conduct", "/sign-in", "/tickets"]) await expectAccessible(page, path);
});

for (const look of ["simple", "immersive"]) {
  test(`the Members area works with a keyboard, a screen reader and a narrow screen in ${look}`, async ({ page, request }) => {
    // No hyphens, so nowhere for a narrow screen to break the address unless the page lets it.
    const email = `e2e-${crypto.randomUUID().replaceAll("-", "")}0000@example.com`;
    await signIn(page, request, email);
    await giveTicket(email);
    await openHostForm();
    await withDb((sql) => sql`update public.profiles set experience = ${look}, first_name = 'Ada' where id = (select id from auth.users where email = ${email})`);
    for (const path of ["", "/updates", "/schedule", "/host", "/host/guidelines", "/community", "/people", "/content", "/settings", "/profile", "/incident", "/accessibility"]) {
      await expectAccessible(page, `/members${path}`);
    }
  });
}
