import { expect, test } from "@playwright/test";

test("a visitor lands on the dock at night, reads a bottle and finds the way in", async ({ page }) => {
  await page.goto("/");

  // Admins name the event on the console's Settings page; it starts as "Limicon <year>".
  await expect(page).toHaveTitle(/^Limicon/);
  const dock = page.getByRole("region", { name: "Welcome to Limicon" });
  await expect(dock.getByText(/^We find ourselves in a liminal space/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Dive in to register" })).toHaveAttribute("href", "/tickets");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.getByRole("button", { name: "Message in a bottle: What Is Open Space?" }).click();
  const message = page.getByRole("dialog", { name: "What Is Open Space?" });
  await expect(message.getByText("Whoever comes are the right people.")).toBeVisible();
  await message.getByRole("button", { name: "Put the message away" }).click();
  await expect(message).toBeHidden();
});

test("tapping Register before the page is ready still dives in, on the same page", async ({ page }) => {
  // The page shows, but its scripts come late, as on a phone with a slow connection.
  let letIn = () => {};
  const late = new Promise<void>((resolve) => (letIn = resolve));
  await page.route("**/assets/*.js", async (route) => {
    await late;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  await page.getByRole("region", { name: "Welcome to Limicon" }).getByRole("link", { name: /^Register/ }).click();
  await expect(page.locator("html")).toHaveClass(/lc-diving/);
  await expect(page).toHaveURL("/");
  await page.evaluate(() => (document.documentElement.dataset.samePage = ""));
  letIn();
  // The scripts load, then the dive takes two seconds.
  await expect(page).toHaveURL("/tickets", { timeout: 15_000 });
  // A dive goes on in the same page; opening the link outright would load a new one.
  await expect(page.locator("html")).toHaveAttribute("data-same-page", "");
});

test("Next bottle stays until all three messages have been shown, whatever order they're opened in", async ({ page }) => {
  await page.goto("/");
  await page.locator("html[data-hydrated]").waitFor();
  const message = page.getByRole("dialog");
  const next = message.getByRole("button", { name: "Next bottle" });

  // Clicked one after another before any message shows, only the last opens, and only it is read.
  await page.locator(".lc-bottle").evaluateAll((bottles) => bottles.forEach((bottle) => (bottle as HTMLElement).click()));
  const titles = new Set<string>();
  for (const more of [true, true, false]) {
    await expect(message).toBeVisible();
    const title = await message.getByRole("heading").innerText();
    titles.add(title);
    await expect(next).toBeVisible({ visible: more });
    if (more) {
      await next.click();
      // The next message, rather than the half second between the two, which a busy machine can miss.
      await expect(message.getByRole("heading")).not.toHaveText(title);
    }
  }
  expect(titles.size).toBe(3);
});

test("About and the FAQ are in the menu, on the same night", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "About" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "About Limicon 2027" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How Limicon Works" })).toBeVisible();
  await page.getByRole("link", { name: "View FAQ" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Frequently Asked Questions" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Register" }).last()).toHaveAttribute("href", "/tickets");
});

test("pages ask search engines not to list them while indexing is off", async ({ request }) => {
  const response = await request.get("/");

  expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
});
