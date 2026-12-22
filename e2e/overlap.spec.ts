import { expect, test } from "@playwright/test";

import { createAccount, giveTicket, newEmail, openHostForm, publishSession, signIn, withDb } from "./support";

test.beforeAll(async () => {
  await openHostForm();
  // Earlier runs' sessions could be on at the hour this one picks.
  await withDb((sql) => sql`delete from public.sessions where title ~ '^Dawn chorus [0-9a-f]{6}$'`);
});

test("a host hears about published sessions at the time they choose, and again on opening a draft", async ({ page, request }) => {
  const [ada, grace] = [newEmail(), newEmail()];
  await createAccount(grace);
  await signIn(page, request, ada);
  await giveTicket(ada);
  await page.goto("/members/host");
  await page.getByText("Have a wonderful session fostering collaboration").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "I've read the guidelines and accept them" }).click();
  await expect(page).toHaveURL("/members/host/new");

  // Nothing is on at this early hour of a day the other tests leave alone.
  const alert = page.getByRole("dialog", { name: /at this time$/ });
  const minute = String(10 + Math.floor(Math.random() * 45));
  const day = `2027-03-${10 + Math.floor(Math.random() * 6)}`;
  await page.getByLabel("Session title").fill("Early birds");
  await page.getByLabel("Date").fill(day);
  await page.getByLabel("Start time").fill(`03:${minute}`);
  await page.getByLabel("Length in minutes").fill("30");
  await page.getByLabel("Time zone").selectOption("UTC");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved as a draft. Only you can see it.")).toBeVisible();
  await expect(alert).toBeHidden();

  // Someone publishes a session at that time; the draft says so as soon as it's opened again.
  const title = `Dawn chorus ${crypto.randomUUID().slice(0, 6)}`;
  await publishSession({ hostEmail: grace, title, startsAt: `${day}T03:${minute}:00Z`, minutes: 30, timeZone: "UTC" });
  await page.reload();
  await expect(alert).toContainText(title);
  await expect(alert).toContainText("You can continue with this time, or choose another time.");
  if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/overlap.png` });
  await alert.getByRole("button", { name: "OK" }).click();
  await expect(alert).toBeHidden();

  // Moving away is quiet; moving back tells them again only after a fresh visit.
  await page.getByLabel("Start time").fill("02:00");
  await page.getByLabel("Start time").blur();
  await page.goto("/members/host/new");
  await page.getByLabel("Time zone").selectOption("UTC");
  await page.getByLabel("Date").fill(day);
  await page.getByLabel("Start time").fill(`03:${minute}`);
  await page.getByLabel("Length in minutes").fill("30");
  await expect(alert).toContainText(title);
  await alert.getByRole("button", { name: "Close" }).click();
  await expect(alert).toBeHidden();
});
