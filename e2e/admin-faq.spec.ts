import { expect, test, type Locator, type Page } from "@playwright/test";

import { newEmail, signIn, withDb } from "./support";

/** Drags a question by its row to the middle of another line and just past it, in steps, as a hand does. */
async function drag(page: Page, from: Locator, to: Locator) {
  await to.scrollIntoViewIfNeeded();
  const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!];
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + (b.y > a.y ? b.height - 3 : 3), { steps: 25 });
  await page.mouse.up();
}

test("the add form empties once a question is added, keeps what's written while rearranging, and questions drag under other headlines", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${email}
  `);
  const run = crypto.randomUUID().slice(0, 8);
  try {
    await page.goto("/admin/faq");
    await page.locator("html[data-hydrated]").waitFor();
    const form = page.getByRole("region", { name: "Add a question" });
    const question = form.getByLabel("Question", { exact: true });
    const answer = form.getByLabel("Answer", { exact: true });
    const headline = form.getByLabel("Headline");
    const publish = form.getByLabel("Show on the public FAQ page");

    // Twice, as the second time starts from the address the first one left.
    for (const name of [`First ${run}`, `Second ${run}`]) {
      await question.fill(name);
      await answer.fill("Yes.");
      await headline.selectOption("Get Involved");
      await publish.uncheck();
      await form.getByRole("button", { name: "Add question" }).click();
      await expect(page.getByRole("region", { name: "Get Involved" }).getByText(name)).toBeVisible();
      await expect(question).toHaveValue("");
      await expect(answer).toHaveValue("");
      await expect(headline).toHaveValue("");
      await expect(publish).toBeChecked();
    }

    // Rearranging shows only the questions, and leaves a half-written one alone.
    await question.fill("Half-written");
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/list.png`, fullPage: true });
    await page.getByRole("link", { name: "Rearrange" }).click();
    const lines = page.getByRole("list", { name: "Questions in order" }).getByRole("listitem");
    const line = (text: string) => lines.filter({ hasText: text });
    await expect(form).toBeHidden();
    await drag(page, line(`Second ${run}`), line(`First ${run}`));
    await drag(page, line(`First ${run}`), line("Accessibility").first());
    // The arrow keys do the same.
    await page.getByRole("button", { name: `Move Second ${run}` }).press("ArrowDown");
    await expect(page.getByText(`Second ${run}: Accessibility, number 1`)).toBeAttached();
    if (process.env.LOOK) await page.screenshot({ path: `${process.env.LOOK}/rearrange.png`, fullPage: true });
    await page.getByRole("button", { name: "Save order" }).click();
    await expect(page.getByText("Order saved.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Accessibility" }).getByRole("listitem").filter({ hasText: run })).toHaveText([/^Second/, /^First/]);
    await expect(question).toHaveValue("Half-written");
    if (process.env.LOOK) {
      await page.goto("/faq");
      await page.screenshot({ path: `${process.env.LOOK}/public.png`, fullPage: true });
      await page.goBack();
      await page.locator("html[data-hydrated]").waitFor();
      await question.fill("Half-written");
    }

    // So does a refused one, which has no answer yet.
    await form.getByRole("button", { name: "Add question" }).click();
    await expect(answer).toHaveAttribute("aria-invalid", "true");
    await expect(question).toHaveValue("Half-written");
  } finally {
    await withDb((sql) => sql`delete from public.faq_entries where question like ${`% ${run}`}`);
  }
});
