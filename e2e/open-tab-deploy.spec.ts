import { expect, test, type Page } from "@playwright/test";

// What an open tab does when a deploy replaces its code (docs/strategy-deployment.md). Back is in
// back-after-deploy.spec.ts, which needs a different browser.

/** The path of each whole page load, in order. */
function documentLoads(page: Page) {
  const paths: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "document" && r.frame() === page.mainFrame()) paths.push(new URL(r.url()).pathname);
  });
  return paths;
}

const footerLink = (page: Page, name: string) => page.getByRole("contentinfo").getByRole("link", { name }).first();

test("a link whose page code a deploy removed still arrives at its page", async ({ page }) => {
  await page.goto("/privacy");
  await page.locator("html[data-hydrated]").waitFor();

  // The page's code file this tab knows of is gone, once.
  let removed = 0;
  await page.route(/\/assets\/faq-[^/]+\.js$/, async (route) => {
    if (removed++ === 0) return route.fulfill({ status: 404, body: "" });
    return route.continue();
  });

  await footerLink(page, "FAQ").click();
  await expect(page).toHaveURL("/faq");
  await expect(page.getByRole("heading", { level: 1, name: "Frequently Asked Questions" })).toBeVisible();
  expect(removed).toBeGreaterThan(0);
});

test("a whole page load that never arrives leaves the in-app page, with its own address", async ({ page }) => {
  await page.route("**/version?*", (route) => route.fulfill({ json: { build: "2099-01-01T00:00:00.000Z" } }));
  await page.goto("/privacy");
  await page.locator("html[data-hydrated]").waitFor();
  // A 204 leaves the browser where it is, as staying to keep unsaved work does.
  await page.route("**/faq", (route) => (route.request().resourceType() === "document" ? route.fulfill({ status: 204 }) : route.continue()));

  // Coming back to the tab after the 10 minutes between checks asks /version. A string, since the
  // e2e TypeScript config has no browser types.
  await page.evaluate("{ const now = Date.now; Date.now = () => now() + 11 * 60_000; window.dispatchEvent(new Event('focus')); }");
  await expect(page.getByRole("status").filter({ hasText: "A new version of the app is ready." })).toBeVisible();

  await footerLink(page, "FAQ").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frequently Asked Questions" })).toBeVisible();
  // The address waits 5 seconds for the whole load, then goes ahead.
  await expect(page).toHaveURL("/faq", { timeout: 10_000 });
  await page.evaluate("history.back()");
  await expect(page).toHaveURL("/privacy");
});

test("an error on a replaced build reloads the page by itself, but only once", async ({ page }) => {
  await page.route("**/version?*", (route) => route.fulfill({ json: { build: "2099-01-01T00:00:00.000Z" } }));
  await page.route(/\/(faq|privacy)\.data/, (route) => route.fulfill({ status: 500, body: "" }));
  const loads = documentLoads(page);
  await page.goto("/privacy");
  await page.locator("html[data-hydrated]").waitFor();

  await footerLink(page, "FAQ").click();
  await expect(page.getByRole("heading", { level: 1, name: "Frequently Asked Questions" })).toBeVisible();
  await page.locator("html[data-hydrated]").waitFor();
  expect(loads).toEqual(["/privacy", "/faq"]);

  // The same build again, as when a deploy hasn't reached every server: the member decides.
  await footerLink(page, "Privacy Policy").click();
  await expect(page.getByText("this page is still running the old one")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  expect(loads).toEqual(["/privacy", "/faq"]);
});

test("an error after sending a form on a replaced build waits for the member to reload", async ({ page }) => {
  await page.route("**/version?*", (route) => route.fulfill({ json: { build: "2099-01-01T00:00:00.000Z" } }));
  await page.route("**/sign-in.data*", (route) => route.fulfill({ status: 500, body: "" }));
  const loads = documentLoads(page);
  await page.goto("/sign-in");
  await page.locator("html[data-hydrated]").waitFor();

  await page.getByLabel("Email").fill("e2e-stale@example.com");
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();

  await expect(page.getByText("anything you just sent may not have been saved")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  expect(loads).toEqual(["/sign-in"]);
});
