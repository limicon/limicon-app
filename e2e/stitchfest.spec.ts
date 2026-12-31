import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, setName, signIn, withDb } from "./support";

test("a member applies with a photo, and an admin approves it onto the Stitchfest page", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  // Its own name, since applications from other runs stay on the page.
  const run = crypto.randomUUID().slice(0, 8);
  const name = `Ada Weaver-${run}`;
  await setName(email, "Ada", `Weaver-${run}`);
  await withDb(async (sql) => {
    await sql`update public.profiles set experience = 'simple' where id = (select id from auth.users where email = ${email})`;
    await sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${email}`;
  });
  const title = `Quilt ${run}`;

  await page.goto("/members");
  await page.getByRole("navigation", { name: "Members" }).getByRole("link", { name: "Stitchfest" }).click();
  await page.getByRole("link", { name: "Submit my application" }).click();
  await expect(page.getByRole("main").getByText(name)).toBeVisible();
  await expect(page.getByRole("main").getByText(email)).toBeVisible();

  // Nothing filled in: each required question is marked, and nothing is sent.
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByText("Give your stitch a title.")).toBeVisible();
  await expect(page.getByText("Check at least one.")).toBeVisible();

  await page.getByLabel("Stitch Title").fill(title);
  await page.getByLabel("Stitch Description").fill("word ".repeat(101));
  await expect(page.getByText("101 of 100 words")).toBeVisible();
  await page.getByLabel("Stitch Description").fill("A quilt of the river. Every square is a neighbor's story.");
  await page.getByLabel("Funding").check();
  await page.getByLabel("Other:").check();
  await page.getByLabel("What else you're looking for").fill("A venue");
  await page.getByLabel("Project link").fill("quilt.example.org");
  await page.locator('input[type="file"]').setInputFiles("public/logo-square.png");
  await page.getByRole("dialog").getByRole("button", { name: "Use this photo" }).click();
  // The browser compresses the photo when it has a spare moment: usually under 0.1 seconds, but over 6 on a busy computer.
  await expect(page.getByRole("img", { name: "Your stitch's photo" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByRole("heading", { name: "Your application was sent." })).toBeVisible();
  await expect(page.getByRole("heading", { name: title })).toHaveCount(0);

  await page.goto("/admin/forms");
  await expect(page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: /Forms \d+ to look at/ })).toBeVisible();
  await page.getByRole("link", { name: /Submissions \(\d+\) for Stitchfest Application/ }).click();
  await page.getByRole("button", { name: `Approve ${title}` }).click();
  await expect(page.getByRole("button", { name: `Take off the page: ${title}` })).toBeVisible();

  await page.getByRole("link", { name: "View the page" }).click();
  const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title }) });
  await expect(card.getByRole("link", { name })).toBeVisible();
  await expect(card.getByText("Looking for: Funding, A venue")).toBeVisible();
  await expect(card.getByRole("link", { name: /View the project/ })).toHaveAttribute("href", "https://quilt.example.org/");
});
