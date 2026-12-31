import { expect, test } from "@playwright/test";

import { newEmail, setName, signIn, withDb } from "./support";

test("a task's comment is answered where it's read, on the Tasks page or the task's own, tagging its writer", async ({ browser, page, request }) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const [ada, bo] = [newEmail(), newEmail()];
  const bos = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await signIn(page, request, ada);
  await setName(ada, "Ada", `Zq${tag}`);
  await signIn(bos, request, bo);
  await setName(bo, "Bo", `Zq${tag}`);
  await withDb((sql) => sql`
    with people as (
      insert into public.admin_permissions (profile_id, permission, granted_at) select id, 'full', now() from auth.users where email in (${ada}, ${bo}) returning profile_id
    ), task as (
      insert into public.admin_tasks (title, created_by) select ${`Replies ${tag}`}, id from auth.users where email = ${ada} returning id, created_by
    ), comment as (
      insert into public.admin_task_comments (task_id, author_id, body, mentions)
      select task.id, created_by, ${`@Bo Zq${tag} which room?`}, jsonb_build_array(jsonb_build_object('id', b.id, 'name', ${`Bo Zq${tag}`}::text))
      from task, auth.users b where b.email = ${bo} returning id
    )
    insert into public.admin_task_comment_tags (comment_id, profile_id) select comment.id, b.id from comment, auth.users b where b.email = ${bo}
  `);

  // Bo answers from the Tasks page.
  await bos.goto("/admin/tasks");
  await bos.locator("html[data-hydrated]").waitFor();
  const tagged = bos.getByRole("region", { name: "Tagged in comments" });
  await tagged.getByRole("button", { name: `Reply to Ada Zq${tag}` }).click();
  const box = tagged.getByRole("combobox", { name: `Reply to Ada Zq${tag}` });
  await expect(box).toHaveValue(`@Ada Zq${tag} `);
  await expect(box).toBeFocused();
  await bos.keyboard.type("the lake room");
  await bos.screenshot({ path: test.info().outputPath("list-writing.png"), fullPage: true });
  await tagged.getByRole("button", { name: "Post reply" }).click();
  await expect(box).toHaveCount(0);
  await expect(tagged.getByRole("list", { name: `Replies to Ada Zq${tag}` })).toContainText("the lake room");

  // It tags Ada, who answers it on the task's page; both see one conversation.
  await page.goto("/admin/tasks");
  await page.getByRole("region", { name: "Tagged in comments" }).getByRole("link", { name: `Replies ${tag}` }).click();
  // The list has the same Reply buttons, so wait until it's gone.
  await page.getByRole("heading", { level: 1, name: `Replies ${tag}` }).waitFor();
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: `Reply to Bo Zq${tag}` }).click();
  await expect(page.getByRole("combobox", { name: `Reply to Bo Zq${tag}` })).toHaveValue(`@Bo Zq${tag} `);
  await page.keyboard.type("perfect");
  await page.getByRole("button", { name: "Post reply" }).click();
  // The box closes once the reply is saved; until then it's an item of the list too.
  await expect(page.getByRole("combobox", { name: `Reply to Bo Zq${tag}` })).toHaveCount(0);
  await expect(page.getByRole("list", { name: `Replies to Ada Zq${tag}` }).getByRole("listitem")).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath("task.png"), fullPage: true });

  await bos.setViewportSize({ width: 375, height: 812 });
  await bos.reload();
  await bos.locator("html[data-hydrated]").waitFor();
  await expect(tagged.getByRole("list", { name: `Replies to Ada Zq${tag}` }).getByRole("listitem")).toHaveCount(2);
  expect(await bos.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await tagged.getByRole("button", { name: `Reply to Ada Zq${tag}` }).last().click();
  await expect(box).toBeFocused();
  await bos.screenshot({ path: test.info().outputPath("phone.png") });
});
