import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import { newEmail, signInByEmail, signInLink, useSession } from "./support";

/** Asks for a link from the sign-in page at `path`, and returns it unopened. */
async function requestLink(page: Page, request: APIRequestContext, path: string, email: string) {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: /^Check your email$/i })).toBeVisible({ timeout: 15_000 });
  return signInLink(request, email);
}

test("a visitor signs in with an emailed link and lands on registration", async ({ page, request }) => {
  const email = newEmail();

  await signInByEmail(page, request, email);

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
  const link = await requestLink(page, request, "/sign-in", email);

  // A scanner fetches the link without running its script.
  const scan = await request.get(link);
  expect(scan.status()).toBe(200);
  expect(scan.headers()["cache-control"]).toBe("no-store");

  // A browser that never asked for the link, such as the phone the email was opened on, checks first.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link);
  await expect(otherPage.getByText(email)).toBeVisible();
  await otherPage.getByRole("button", { name: "Yes, sign me in" }).click();
  await expect(otherPage).toHaveURL(/\/tickets$/);
  // Signed in, so the sign-in page sends it on.
  await otherPage.goto("/sign-in");
  await expect(otherPage).toHaveURL(/\/tickets$/);
  await other.close();
});

test("a used link sends the visitor back to sign in", async ({ page, request }) => {
  const email = newEmail();
  await signInByEmail(page, request, email);
  const link = await signInLink(request, email);

  await page.context().clearCookies();
  await page.goto(link);
  await expect(page).toHaveURL(/\/sign-in\?error=link$/);
  await expect(page.getByRole("alert")).toContainText("That sign-in link didn't work");
});

test("Continue stays hidden while the link signs in, so its token is sent once", async ({ page, request }) => {
  const email = newEmail();
  const link = await requestLink(page, request, "/sign-in", email);

  // Answers the page's own post with nothing, so the browser stays on the page as it would while
  // waiting, and the token isn't spent. Playwright can't look at a page mid-navigation.
  let posts = 0;
  const callback = "**/auth/callback";
  await page.route(callback, async (route) => {
    posts++;
    await route.fulfill({ status: 204 });
  });
  await page.goto(link, { waitUntil: "commit" });
  await expect.poll(() => posts).toBe(1);
  await expect(page.getByRole("heading", { name: "Signing you in…" })).toBeVisible();
  await expect(page.locator("#verify button")).toBeHidden();

  await page.unroute(callback);
  await page.goto(link);
  await expect(page).toHaveURL(/\/tickets$/);
});

test("Continue signs in when the page's script doesn't run", async ({ page, request, browser }) => {
  const link = await requestLink(page, request, "/sign-in", newEmail());
  const other = await browser.newContext({ javaScriptEnabled: false });
  const otherPage = await other.newPage();
  await otherPage.goto(link);
  await otherPage.getByRole("button", { name: "Yes, sign me in" }).click();
  await expect(otherPage).toHaveURL(/\/tickets$/);
  await other.close();
});

test("a link opened in another browser goes on to the page its request started from", async ({ page, request, browser }) => {
  // To a Liminal Calendar page.
  const liminalLink = await requestLink(page, request, "/liminal/sign-in?next=/liminal/members", newEmail());
  const liminal = await browser.newContext();
  const liminalPage = await liminal.newPage();
  await liminalPage.goto(liminalLink);
  await liminalPage.getByRole("button", { name: "Yes, sign me in" }).click();
  await expect(liminalPage).toHaveURL(/\/liminal\/members$/);
  await liminal.close();

  // To a session's Join link, which sends on whoever has no ticket.
  const session = crypto.randomUUID();
  const joinLink = await requestLink(page, request, `/sign-in?join=${session}`, newEmail());
  const join = await browser.newContext();
  const joinPage = await join.newPage();
  const joining = joinPage.waitForRequest((r) => new URL(r.url()).pathname === `/members/schedule/${session}/join`);
  await joinPage.goto(joinLink);
  await joinPage.getByRole("button", { name: "Yes, sign me in" }).click();
  await joining;
  await join.close();
});

test("a link edited to go on to another page goes to the usual one", async ({ page, request, browser }) => {
  // In the address, which the page leaves out of its form.
  const link = new URL(await requestLink(page, request, "/liminal/sign-in?next=/liminal/members", newEmail()));
  expect(link.searchParams.get("next")).toBe("/liminal/members");
  link.searchParams.set("next", "//evil.example");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await otherPage.goto(link.href);
  await otherPage.getByRole("button", { name: "Yes, sign me in" }).click();
  await expect(otherPage).toHaveURL("/tickets");
  await other.close();

  // In the form itself.
  const second = new URL(await requestLink(page, request, "/sign-in", newEmail()));
  const post = await request.post("/auth/callback", {
    form: { token_hash: second.searchParams.get("token_hash")!, next: "https://evil.example/liminal" },
    maxRedirects: 0,
  });
  expect(post.status()).toBe(303);
  expect(post.headers().location).toBe("/tickets");
});

test("a session made with a password straight from Supabase opens nothing", async ({ page, request }) => {
  const response = await request.post(`${process.env.SUPABASE_API_URL}/auth/v1/signup`, {
    headers: { apikey: process.env.SUPABASE_ANON_KEY! },
    data: { email: newEmail(), password: crypto.randomUUID() },
  });
  const session = await response.text();
  expect(JSON.parse(session).access_token).toBeTruthy();
  await useSession(page, session);
  // Someone signed in would go straight on from here.
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByLabel("Email")).toBeVisible();
});
