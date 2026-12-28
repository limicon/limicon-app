import { expect, test } from "@playwright/test";

import { newEmail, setName, signIn, withDb } from "./support";

test("a tag turns blue as it's typed, exactly over the box's own words, and a pasted address can be clicked", async ({ browser, page, request }) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [ada, bo] = [newEmail(), newEmail()];
  await signIn(page, request, ada);
  await setName(ada, "Ada", `Zq${tag}`);
  await signIn(await (await browser.newContext()).newPage(), request, bo);
  await setName(bo, "Bo", `Zq${tag}`);
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission, granted_at, teams) select id, 'full', now(), '{organizing}' from auth.users where email in (${ada}, ${bo})
  `);
  const blue = "rgb(26, 95, 208)";

  await page.goto("/admin/tasks/new");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("textbox", { name: "Task", exact: true }).fill(`Links ${tag}`);
  const note = page.getByRole("combobox", { name: /comment/i });
  // Enough lines to scroll the box, so the colored words have to follow it.
  await note.fill(`${"A line of words that is long enough to wrap onto the next one. ".repeat(12)}\nhttps://example.org/doc_(one)\n`);
  await note.press("ControlOrMeta+End");
  await note.pressSequentially(`Hi @Zq${tag}`);
  await page.getByRole("option", { name: `Bo Zq${tag}` }).click();
  const typed = page.locator(".tags-over .tag-typed");
  await expect(typed).toHaveText(`@Bo Zq${tag}`);
  await expect(typed).toHaveCSS("color", blue);
  const [box, over] = await Promise.all([note, page.locator(".tags-over")].map((l) => l.evaluate((el) => ({
    scrolls: el.scrollHeight > el.clientHeight, top: el.scrollTop, height: el.scrollHeight, width: el.clientWidth,
  }))));
  expect(box!.scrolls).toBe(true);
  expect(over).toEqual(box);
  await note.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("typed.png") });
  await page.getByRole("button", { name: "Add task" }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/new"));

  await page.goto("/admin/tasks");
  await page.getByRole("link", { name: `Links ${tag}` }).first().click();
  const address = page.getByRole("link", { name: "https://example.org/doc_(one)" });
  await expect(address).toHaveAttribute("href", "https://example.org/doc_(one)");
  await expect(address).toHaveAttribute("target", "_blank");
  await page.screenshot({ path: test.info().outputPath("posted.png") });

  // The formatted boxes color a tag too.
  await page.goto("/admin/discussions");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("form", { name: "Write a post" }).getByRole("textbox", { name: "Your post" }).click();
  await page.keyboard.type(`Hi @Zq${tag}`);
  await page.getByRole("option", { name: `Bo Zq${tag}` }).click();
  await page.keyboard.type("and @everyone");
  await expect(page.locator(".rich-text-editor .tag-typed")).toHaveText([`@Bo Zq${tag}`, "@everyone"]);
  await expect(page.locator(".rich-text-editor .tag-typed").first()).toHaveCSS("color", blue);
  await page.screenshot({ path: test.info().outputPath("discussion.png") });
});
