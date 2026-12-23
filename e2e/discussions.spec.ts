import { expect, test } from "@playwright/test";

import { expectNews, newEmail, setName, signIn, withDb } from "./support";

async function giveRole(email: string, role: string) {
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission, granted_at, teams) select id, ${role}, now() - interval '1 day', '{organizing}' from auth.users where email = ${email}
  `);
}

test("the Organizing Team talks in separate posts, sees what's new, ignores posts, and makes tasks from comments", async ({ browser, page, request }) => {
  test.slow();
  const tag = crypto.randomUUID().slice(0, 8);
  const [ada, bo] = [newEmail(), newEmail()];
  await signIn(page, request, ada);
  await setName(ada, "Ada", `Zq${tag}`);
  await giveRole(ada, "full");
  const boPage = await (await browser.newContext()).newPage();
  await signIn(boPage, request, bo);
  await setName(bo, "Bo", `Zq${tag}`);
  await giveRole(bo, "full");
  // Only this test's posts count in the badge.
  await withDb((sql) => sql`
    insert into public.discussion_reads (profile_id, post_id, seen_at) select u.id, p.id, now() from auth.users u, public.discussion_posts p where u.email in (${ada}, ${bo})
  `);

  await page.goto("/admin/discussions");
  await page.locator("html[data-hydrated]").waitFor();
  const write = page.getByRole("form", { name: "Write a post" });
  for (const words of [`Which hall ${tag}`, `Printer ink ${tag}`]) {
    await write.getByRole("textbox", { name: "Your post" }).click();
    await page.keyboard.type(words);
    await write.getByRole("button", { name: "Post", exact: true }).click();
    await expect(page.getByRole("article").filter({ hasText: words })).toBeVisible();
  }

  await boPage.goto("/admin");
  const badge = boPage.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: /Discussions/ });
  await expect(badge).toContainText("2 new");
  await badge.click();
  await boPage.locator("html[data-hydrated]").waitFor();
  const hall = boPage.getByRole("article").filter({ hasText: `Which hall ${tag}` });
  await expect(hall.getByText("New", { exact: true })).toBeVisible();
  // Looking at them is enough to count them as read, once they're on the screen.
  for (const post of [hall, boPage.getByRole("article").filter({ hasText: `Printer ink ${tag}` })]) {
    const seen = boPage.waitForRequest((r) => r.method() === "POST" && (r.postData() ?? "").includes("intent=seen"), { timeout: 3_000 }).catch(() => null);
    await post.getByRole("button", { name: /^Ignore/ }).scrollIntoViewIfNeeded();
    await seen;
  }
  await expect(badge).not.toContainText("new", { timeout: 15_000 });

  await hall.getByRole("button", { name: "Comment", exact: true }).first().click();
  await hall.getByRole("textbox", { name: "Write a comment" }).click();
  await boPage.keyboard.type("The big one");
  await boPage.keyboard.press("Enter");
  await expect(hall.getByText("The big one")).toBeVisible();
  // The post folds before the choice is saved, and reloading sooner would show it as it was.
  const ignoreSaved = boPage.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes("intent=ignore"));
  await boPage.getByRole("button", { name: `Ignore Ada Zq${tag}'s post` }).first().click();
  await expect(boPage.getByRole("article", { name: `Ignored post by Ada Zq${tag}` })).toContainText(`Printer ink ${tag}`);
  // However long its words, an ignored post stays as wide as the page.
  await withDb((sql) => sql`update public.discussion_posts set body = ${"many words and ".repeat(40) + `Printer ink ${tag}`} where body = ${`Printer ink ${tag}`}`);
  await ignoreSaved;
  await boPage.reload();
  const folded = boPage.getByRole("article", { name: `Ignored post by Ada Zq${tag}` });
  await expect(folded).toContainText("many words");
  expect(await folded.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThanOrEqual(await hall.evaluate((el) => el.getBoundingClientRect().width));

  // Ada's open page brings Bo's comment in by itself; her reply tags him.
  const mine = page.getByRole("article").filter({ hasText: `Which hall ${tag}` });
  await expectNews(page, () => expect(mine.getByRole("button", { name: /View comments \(1\)/ })).toBeVisible({ timeout: 1000 }));
  await mine.getByRole("button", { name: /View comments/ }).click();
  await mine.getByRole("button", { name: `Reply to Bo Zq${tag}` }).click();
  await expect(mine.getByRole("textbox", { name: `Reply to Bo Zq${tag}` })).toContainText(`@Bo Zq${tag}`);
  await mine.getByRole("textbox", { name: `Reply to Bo Zq${tag}` }).press("End");
  await page.keyboard.type("booked");
  await page.keyboard.press("Enter");
  await expect(mine.getByRole("list", { name: `Replies to Bo Zq${tag}` })).toContainText("booked");

  // She goes on about the ink: nothing for Bo, who ignores it, but the reply he's tagged in.
  const ink = page.getByRole("article").filter({ hasText: `Printer ink ${tag}` });
  await ink.getByRole("button", { name: "Comment", exact: true }).first().click();
  await ink.getByRole("textbox", { name: "Write a comment" }).click();
  await page.keyboard.type("Ordered");
  // The box she types in shows the word too, so wait for the comment to be saved.
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes("Ordered"));
  await page.keyboard.press("Enter");
  await saved;
  await expect(ink.getByText("Ordered")).toBeVisible();
  await boPage.goto("/admin");
  await expect(badge).toContainText("1 new");

  // Bo's comment becomes a task: the arrow brings its words over, to change.
  await mine.getByRole("button", { name: `Make a task from Bo Zq${tag}'s comment` }).click();
  const dialog = page.getByRole("dialog", { name: "Make a task" });
  await expect(dialog.getByText("The big one", { exact: true })).toBeVisible();
  const words = dialog.getByRole("textbox", { name: "Task", exact: true });
  await expect(words).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "Make task" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Use the suggested text" }).click();
  await expect(words).toHaveValue("The big one");
  await words.fill(`Book the big one ${tag}`);
  await dialog.getByLabel("Responsible").fill(`Bo Zq${tag}`);
  await dialog.getByRole("option", { name: `Bo Zq${tag}` }).click();
  await dialog.getByRole("button", { name: "Make task" }).click();
  await expect(dialog).toHaveCount(0);
  await mine.getByRole("link", { name: `Book the big one ${tag}` }).click();
  await expect(page.getByRole("heading", { name: `Book the big one ${tag}` })).toBeVisible();
  await expect(page.getByRole("link", { name: "A post in Discussions" })).toBeVisible();
  const taskUrl = page.url();

  // An admin on the Tech Team sees the task, but not Discussions: no menu item, no link, and the addresses refuse them.
  await withDb(async (sql) => {
    await sql`update public.admin_permissions set teams = '{tech}' where profile_id = (select id from auth.users where email = ${bo})`;
  });
  await boPage.goto("/admin");
  await expect(boPage.getByRole("navigation", { name: "Admin" })).not.toContainText("Discussions");
  await boPage.goto(taskUrl);
  await expect(boPage.getByRole("heading", { name: `Book the big one ${tag}` })).toBeVisible();
  await expect(boPage.getByText("A post in Discussions")).toHaveCount(0);
  for (const path of ["", "/version", "/pictures/3f2a0000-0000-4000-8000-000000000001.png"]) {
    expect((await boPage.goto(`/admin/discussions${path}`))!.status()).toBe(403);
  }
  await withDb(async (sql) => {
    await sql`delete from public.admin_tasks where title like ${`%${tag}`}`;
    await sql`delete from public.discussion_posts where body like ${`%${tag}`}`;
  });
});
