import { expect, test } from "@playwright/test";

test("a visitor lands on the dock at night, reads a bottle and finds the way in", async ({ page }) => {
  await page.goto("/");

  // Admins name the event on the console's Settings page; it starts as "Limicon <year>".
  await expect(page).toHaveTitle(/^Limicon/);
  const dock = page.getByRole("region", { name: "Welcome to Limicon" });
  await expect(dock.getByText(/^We find ourselves in a liminal space/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Dive in to register" })).toHaveAttribute("href", "/tickets");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.getByRole("button", { name: "Message in a bottle: What is Open Space?" }).click();
  const message = page.getByRole("dialog", { name: "What is Open Space?" });
  await expect(message.getByText("Whoever comes are the right people.")).toBeVisible();
  await message.getByRole("button", { name: "Put the message away" }).click();
  await expect(message).toBeHidden();
});

test("About and the FAQ are in the menu, on the same night", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "About" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "About Limicon 2027" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "How Limicon Works" })).toBeVisible();
  await page.getByRole("link", { name: "View FAQ" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Frequently asked questions" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Register" }).last()).toHaveAttribute("href", "/tickets");
});

test("pages ask search engines not to list them while indexing is off", async ({ request }) => {
  const response = await request.get("/");

  expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
});
