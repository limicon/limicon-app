import { expect, test, type Page } from "@playwright/test";

// Chrome keeps a page someone leaves in memory and shows it again on Back (the back/forward cache).
// Playwright turns that off unless told not to, and the headless shell it uses by default doesn't
// have it, so these run in full Chromium.
test.use({ channel: "chromium", launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] } });

/** Clicks from the privacy page to the FAQ, and waits for the FAQ to arrive as a whole page load. */
async function leaveForFaq(page: Page) {
  const wholeLoad = page.waitForRequest((r) => r.resourceType() === "document" && new URL(r.url()).pathname === "/faq");
  await page.getByRole("contentinfo").getByRole("link", { name: "FAQ" }).first().click();
  await wholeLoad;
}

/** Goes Back from the FAQ, and expects the privacy page: reloaded, with the FAQ still ahead of it. */
async function expectBackToReload(page: Page) {
  const historyLength = await page.evaluate("history.length");
  const reload = page.waitForRequest((r) => r.resourceType() === "document" && new URL(r.url()).pathname === "/privacy", { timeout: 5_000 });
  // Strings, since the e2e TypeScript config has no browser types.
  await page.evaluate("history.back()");
  await reload;
  await expect(page).toHaveURL("/privacy");
  await page.locator("html[data-hydrated]").waitFor();
  await expect(page.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
  // A page Chrome hadn't kept would arrive as "back_forward", and this would test nothing.
  expect(await page.evaluate(`performance.getEntriesByType("navigation")[0].type`)).toBe("reload");
  expect(await page.evaluate("history.length")).toBe(historyLength);
  await page.evaluate("history.forward()");
  await expect(page).toHaveURL("/faq");
}

test("Back after a deploy returns to the page, not an error", async ({ page }) => {
  // Until a page loads whole, the server tells the tab that a deploy replaced its route list.
  let deployed = true;
  await page.route("**/__manifest?*", (route) =>
    deployed ? route.fulfill({ status: 204, headers: { "X-Remix-Reload-Document": "true" } }) : route.continue(),
  );
  await page.goto("/privacy");
  await page.locator("html[data-hydrated]").waitFor();

  await leaveForFaq(page);
  deployed = false;
  await expect(page).toHaveURL("/faq");
  await page.locator("html[data-hydrated]").waitFor();

  // React Router gives up on the page it was leaving after 5 seconds, which mustn't show either.
  await page.waitForTimeout(5_500);
  await expectBackToReload(page);
});

test("Back in a tab that knew of the deploy returns to the page the first time", async ({ page }) => {
  await page.route("**/version?*", (route) => route.fulfill({ json: { build: "2099-01-01T00:00:00.000Z" } }));
  // The FAQ's data isn't stubbed: it usually beats the whole page load, which is when the FAQ could
  // land in the history twice. Holding it in `page.route` also stops Forward working in the test.
  await page.goto("/privacy");
  await page.locator("html[data-hydrated]").waitFor();

  // Coming back to the tab after the 10 minutes between checks asks /version. Only `Date.now` moves:
  // Playwright's fake clock numbers timers from a trillion, and the reload clears every one below.
  await page.evaluate("{ const now = Date.now; Date.now = () => now() + 11 * 60_000; }");
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await expect(page.getByRole("status").filter({ hasText: "A new version of the app is ready." })).toBeVisible();

  await leaveForFaq(page);
  await expect(page).toHaveURL("/faq");
  await page.locator("html[data-hydrated]").waitFor();
  await expectBackToReload(page);
});
