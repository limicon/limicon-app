import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, setName, signIn, withDb } from "./support";

/** Gives the account for `email` the Admin role, which can post updates. */
async function makeAdmin(email: string) {
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission)
    select id, 'full' from auth.users where email = ${email}
  `);
}

test("a poster adds an update, and a member likes it and comments", async ({ browser, request }) => {
  const title = `Week one news ${crypto.randomUUID().slice(0, 8)}`;

  // The poster writes the post.
  const posterEmail = newEmail();
  const poster = await browser.newPage();
  await signIn(poster, request, posterEmail);
  await setName(posterEmail, "Pat", "Poster");
  await makeAdmin(posterEmail);
  await poster.goto("/members/updates");
  await poster.getByRole("link", { name: "+ Add new post" }).click();
  await expect(poster.getByLabel("Start from")).toContainText("Newsletter");
  await poster.getByLabel("Title").fill(title);
  await poster.getByRole("textbox", { name: "Post" }).fill("Sessions start Monday.");
  await poster.getByRole("button", { name: "Post", exact: true }).click();
  await expect(poster).toHaveURL("/members/updates");
  const posted = poster.getByRole("article", { name: title });
  await expect(posted).toContainText("Sessions start Monday.");
  await expect(posted.getByRole("button", { name: /View comments/ })).toHaveCount(0);

  // A member sees it, without the button to post.
  const memberEmail = newEmail();
  const member = await browser.newPage();
  await signIn(member, request, memberEmail);
  await setName(memberEmail, "Mo", "Member");
  await giveTicket(memberEmail);
  // Members home flags posts the member hasn't seen, until they open Updates.
  await member.goto("/members");
  const updatesCard = member.getByRole("main").getByRole("link", { name: /^Updates/ });
  await expect(updatesCard).toContainText(/\d+ New Updates?/);
  await updatesCard.click();
  await expect(member.getByRole("heading", { name: "Updates", level: 1 })).toBeVisible();
  await expect(member.getByRole("navigation", { name: "Members" }).getByRole("link", { name: /^Updates/ })).not.toContainText("New Update");
  await member.getByRole("link", { name: "Home" }).click();
  await expect(updatesCard).not.toContainText("New Update");
  await member.goto("/members/updates");
  await expect(member.getByRole("link", { name: "+ Add new post" })).toHaveCount(0);
  const post = member.getByRole("article", { name: title });

  await post.getByRole("button", { name: `Like ${title}` }).click();
  await expect(post.getByRole("button", { name: `Reactions to ${title}: 👍 1. See who reacted` })).toBeVisible();

  await post.getByRole("combobox", { name: `Comment on ${title}` }).fill("Can't wait!");
  await post.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(post.getByRole("button", { name: "Hide comments" })).toBeVisible();
  await expect(post.getByRole("listitem")).toContainText("Can't wait!");
  await expect(post.getByRole("combobox", { name: `Comment on ${title}` })).toHaveValue("");

  await post.getByRole("button", { name: "Edit" }).click();
  await post.getByRole("combobox", { name: "Edit your comment" }).fill("Can't wait for Monday!");
  await post.getByRole("button", { name: "Save" }).click();
  // The open edit box already holds the new text and mentions "edited", so wait for it to close,
  // which happens once the save succeeds.
  await expect(post.getByRole("combobox", { name: "Edit your comment" })).toHaveCount(0);
  await expect(post.getByRole("listitem")).toContainText("Can't wait for Monday!");
  await expect(post.getByRole("listitem")).toContainText("edited");

  // The poster is told about the edit.
  await poster.reload();
  const notice = poster.getByRole("region", { name: /edited/ });
  await expect(notice).toContainText("Before: Can't wait!");
  await expect(notice).toContainText("After: Can't wait for Monday!");

  // The member deletes their comment, and the link to comments goes away.
  member.on("dialog", (dialog) => dialog.accept());
  // The page hides the comment before its delete is saved, so wait for the server's answer too.
  // Reloading sooner could cancel the delete or beat it.
  const deleted = member.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/members/updates"));
  await post.getByRole("button", { name: "Delete" }).click();
  expect((await deleted).ok()).toBe(true);
  await expect(post.getByText("Can't wait for Monday!")).toHaveCount(0);
  await member.reload();
  await expect(post.getByRole("button", { name: /View comments/ })).toHaveCount(0);
});

test("an admin saves a template, updates it, and brings its first version back from the Archive", async ({ page, request }) => {
  const run = crypto.randomUUID().slice(0, 8);
  const name = `Weekly ${run}`;
  const email = newEmail();
  await signIn(page, request, email);
  await setName(email, "Pat", "Poster");
  await makeAdmin(email);
  await page.goto("/members/updates/new");
  await page.locator("html[data-hydrated]").waitFor();
  const start = page.getByLabel("Start from");
  const title = page.getByLabel("Title", { exact: true });
  const body = page.getByRole("textbox", { name: "Post" });
  const saveAs = page.getByRole("button", { name: "Save as template" });
  const update = page.getByRole("button", { name: "Update template" });
  const save = async (templateName: string) => {
    await saveAs.click();
    const dialog = page.getByRole("dialog", { name: "Save as template" });
    await dialog.getByLabel("Title of the template").fill(templateName);
    await dialog.getByRole("button", { name: "Save template" }).click();
    return dialog;
  };

  // A blank post offers Save as template. Saving keeps what's written and posts nothing.
  await expect(update).toHaveCount(0);
  await title.fill(`News ${run}`);
  await body.fill("First version");
  const taken = await save("newsletter");
  await expect(taken.getByRole("alert")).toContainText("already a template");
  await taken.getByRole("button", { name: "Cancel" }).click();
  await save(name);
  await expect(page.getByRole("status").filter({ hasText: "Saved as a template" })).toBeVisible();
  await expect(start.locator("option:checked")).toHaveText(name);
  await expect(body).toHaveText("First version");

  // With it open, Update template asks first. No leaves it alone, and Yes overwrites it.
  await page.reload();
  await page.locator("html[data-hydrated]").waitFor();
  await start.selectOption({ label: name });
  await expect(title).toHaveValue(`News ${run}`);
  await expect(body).toHaveText("First version");
  await expect(page.getByRole("button", { name: "Post", exact: true })).toBeVisible();
  await expect(saveAs).toHaveCount(0);
  await body.fill("Second version");
  const sure = page.getByRole("dialog", { name: "Are you sure you want to update this template?" });
  const stored = () => withDb(async (sql) => {
    const [row] = await sql<{ text: string }[]>`select body::text as text from public.update_templates where name = ${name}`;
    return row!.text;
  });
  await update.click();
  await expect(sure).toContainText(`Selecting Yes will overwrite the previous version of ${name}`);
  // It starts on No, so a stray Enter changes nothing.
  await expect(sure.getByRole("button", { name: "No" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sure).toBeHidden();
  expect(await stored()).toContain("First version");
  await update.click();
  await sure.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Template updated" })).toBeVisible();
  expect(await stored()).toContain("Second version");
  expect(await withDb((sql) => sql`select 1 from public.update_posts where title = ${`News ${run}`}`)).toHaveLength(0);

  // The Archive shows the version it replaced, and brings it back.
  await page.goto("/admin/archive?kind=update_templates");
  await page.locator("html[data-hydrated]").waitFor();
  const entry = page.getByRole("main").locator("ol > li").filter({ hasText: name }).filter({ hasText: "Updated Updates template" });
  await entry.getByText("See the earlier version").click();
  await expect(entry.getByText("First version")).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await entry.getByRole("button", { name: "Bring back this version" }).click();
  await expect(page.getByText("Restored. It's back where it was.")).toBeVisible();
  expect(await stored()).toContain("First version");
  await page.goto("/members/updates/new");
  await page.locator("html[data-hydrated]").waitFor();
  await start.selectOption({ label: name });
  await expect(body).toHaveText("First version");

  // Deleting it asks first, starting on No, and keeps what's written. The Archive puts it back.
  const remove = page.getByRole("button", { name: "Delete template" });
  const sureDelete = page.getByRole("dialog", { name: "Are you sure you want to delete this template?" });
  await body.fill("Still here");
  await remove.click();
  await expect(sureDelete.getByRole("button", { name: "No" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sureDelete).toBeHidden();
  await remove.click();
  await sureDelete.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Template deleted" })).toBeVisible();
  await expect(start.locator("option").filter({ hasText: name })).toHaveCount(0);
  await expect(start.locator("option:checked")).toHaveText("Blank post");
  await expect(body).toHaveText("Still here");
  await expect(remove).toHaveCount(0);
  await expect(saveAs).toBeVisible();
  await page.goto("/admin/archive?kind=update_templates&show=deleted");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("main").locator("ol > li").filter({ hasText: name }).getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("Restored. It's back where it was.")).toBeVisible();
  expect(await stored()).toContain("First version");

  // Leaves the shared list of templates as it was.
  await withDb((sql) => sql`delete from public.update_templates where name = ${name}`);
});

test("someone who can post but isn't an admin saves templates and updates only their own, and deletes none", async ({ page, request }) => {
  const email = newEmail();
  const role = `poster_${crypto.randomUUID().slice(0, 8)}`;
  const name = `Pip's ${role}`;
  await signIn(page, request, email);
  await setName(email, "Pip", "Poster");
  await withDb(async (sql) => {
    await sql`insert into public.admin_roles (key, name, privileges) values (${role}, ${role}, '{updates}')`;
    await sql`insert into public.admin_permissions (profile_id, permission) select id, ${role} from auth.users where email = ${email}`;
  });
  const template = (wanted: string) => withDb(async (sql) => {
    const [row] = await sql<{ id: string; body: string }[]>`select id, body::text as body from public.update_templates where name = ${wanted}`;
    return row;
  });
  await page.goto("/members/updates/new");
  await page.locator("html[data-hydrated]").waitFor();
  const body = page.getByRole("textbox", { name: "Post" });
  const update = page.getByRole("button", { name: "Update template" });
  const remove = page.getByRole("button", { name: "Delete template" });

  // The team's template can only be saved as a new one.
  await page.getByLabel("Start from").selectOption({ label: "Newsletter" });
  await expect(page.getByText("You can update only templates you made.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Post", exact: true })).toBeVisible();
  await expect(update).toHaveCount(0);
  await expect(remove).toHaveCount(0);
  await body.fill("Pip's layout");
  await page.getByRole("button", { name: "Save as template" }).click();
  const dialog = page.getByRole("dialog", { name: "Save as template" });
  await dialog.getByLabel("Title of the template").fill(name);
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved as a template" })).toBeVisible();

  // The new one is theirs to update, but not to delete.
  await expect(page.getByText("You can update only templates you made.")).toHaveCount(0);
  await expect(remove).toHaveCount(0);
  await body.fill("Pip's better layout");
  await update.click();
  await page.getByRole("dialog", { name: /update this template/ }).getByRole("button", { name: "Yes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Template updated" })).toBeVisible();
  expect((await template(name))!.body).toContain("Pip's better layout");

  // The server refuses the rest, whatever the page shows.
  const newsletter = (await template("Newsletter"))!;
  const own = (await template(name))!;
  const post = (fields: Record<string, string>) =>
    page.request.post("/members/updates/templates", { form: fields, headers: { Origin: new URL(page.url()).origin } });
  expect(await (await post({ intent: "update", id: newsletter.id, title: "Mine", body: own.body })).json()).toMatchObject({ ok: false });
  for (const { id } of [newsletter, own]) expect((await post({ intent: "delete", id })).status()).toBe(403);
  expect(await template("Newsletter")).toEqual(newsletter);
  expect(await template(name)).toEqual(own);

  // Leaves the shared templates and roles as they were.
  await withDb(async (sql) => {
    await sql`delete from public.update_templates where name = ${name}`;
    await sql`delete from public.admin_permissions where permission = ${role}`;
    await sql`delete from public.admin_roles where key = ${role}`;
  });
});
