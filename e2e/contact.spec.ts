import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, setName, signIn, withDb } from "./support";

test("a member writes to the Organizing Team from the Members area, and a tension offers the Incident Report first", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await setName(email, "Ada", "Example");
  await withDb((sql) => sql`update public.profiles set experience = 'simple' where id = (select id from auth.users where email = ${email})`);
  await page.goto("/members/people");

  await page.getByRole("navigation", { name: "Members" }).getByRole("button", { name: "Contact" }).click();
  const letter = page.getByRole("dialog", { name: "Contact the Organizing Team" });
  await expect(letter.getByLabel("From")).toHaveValue("Ada Example");
  await expect(letter.getByLabel("Write back to")).toHaveValue(email);
  await expect(letter.getByLabel("About").locator("option:enabled")).toHaveText(["General Questions", "Tech & Accessibility", "Concern or Tension"]);

  await letter.getByLabel("About").selectOption("Concern or Tension");
  const ask = page.getByRole("dialog", { name: "Would you like to submit an Incident Report instead?" });
  await expect(ask.getByRole("link", { name: "Yes, open the form" })).toHaveAttribute("href", "/members/incident");
  await ask.getByRole("button", { name: "No, back to my letter" }).click();
  await letter.getByLabel("Dear Organizing Team,").fill("Two sessions clash.");
  await letter.getByRole("button", { name: "Send" }).click();
  await expect(letter.getByRole("status")).toContainText("your letter is on its way");

  const filed = await withDb((sql) => sql`delete from public.inbox_threads where correspondent_email = ${email} returning topic, subject`);
  expect([...filed]).toEqual([{ topic: "concern", subject: "Contact Form: Concern or Tension" }]);
});
