import { expect, test } from "@playwright/test";

import { newEmail, setName, signIn, withDb } from "./support";

async function giveRole(email: string, role: string) {
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission, granted_at) select id, ${role}, now() - interval '1 day' from auth.users where email = ${email}
  `);
}

test("admins talk in separate posts, see what's new in the menu, and ignore what isn't for them", async ({ browser, page, request }) => {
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
  await boPage.getByRole("button", { name: `Ignore Ada Zq${tag}'s post` }).first().click();
  await expect(boPage.getByRole("article", { name: `Ignored post by Ada Zq${tag}` })).toContainText(`Printer ink ${tag}`);

  // Ada's open page brings Bo's comment in by itself; her reply tags him.
  const mine = page.getByRole("article").filter({ hasText: `Which hall ${tag}` });
  await expect(mine.getByRole("button", { name: /View comments \(1\)/ })).toBeVisible({ timeout: 15_000 });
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
  await page.keyboard.press("Enter");
  await expect(ink.getByText("Ordered")).toBeVisible();
  await boPage.goto("/admin");
  await expect(badge).toContainText("1 new");

  // Someone with another role has no menu item, and the address refuses them.
  await withDb(async (sql) => {
    await sql`update public.admin_permissions set permission = 'bookkeeper' where profile_id = (select id from auth.users where email = ${bo})`;
  });
  await boPage.goto("/admin");
  await expect(boPage.getByRole("navigation", { name: "Admin" })).not.toContainText("Discussions");
  for (const path of ["", "/version", "/pictures/3f2a0000-0000-4000-8000-000000000001.png"]) {
    expect((await boPage.goto(`/admin/discussions${path}`))!.status()).toBe(403);
  }
  await withDb((sql) => sql`delete from public.discussion_posts where body like ${`%${tag}`}`);
});
