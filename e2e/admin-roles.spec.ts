import { expect, test } from "@playwright/test";

import { createAccount, newEmail, setName, signIn, withDb } from "./support";

/** Gives the account for `email` the role `role` in the local database. */
async function giveRole(email: string, role: string) {
  await withDb((sql) => sql`
    insert into public.admin_permissions (profile_id, permission)
    select id, ${role} from auth.users where email = ${email}
  `);
}

test("removing someone from a role asks why, and the reason shows in the role history", async ({ page, request }) => {
  const adminEmail = newEmail();
  await signIn(page, request, adminEmail);
  await setName(adminEmail, "Rae", "Remover");
  await giveRole(adminEmail, "full");

  const boEmail = newEmail();
  const bo = `Bo ${crypto.randomUUID().slice(0, 8)}`;
  await createAccount(boEmail);
  await setName(boEmail, bo, "Bookkeeper");
  await giveRole(boEmail, "bookkeeper");

  // From the Team page: Cancel changes nothing, and Remove waits for a reason.
  await page.goto("/admin/team");
  // Remove does nothing until React takes over the page.
  await page.locator("html[data-hydrated]").waitFor();
  const bookkeepers = page.getByRole("region", { name: "Bookkeeper", exact: true });
  const row = bookkeepers.getByRole("listitem").filter({ hasText: bo });
  await row.getByRole("button", { name: "Remove" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove role?" });
  await expect(dialog).toContainText(`${bo} Bookkeeper from the Bookkeeper role`);
  await expect(dialog.getByRole("button", { name: "Remove" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Remove" }).click();
  await dialog.getByLabel("Reason").fill("Handed the books to Cy");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Role removed.")).toBeVisible();
  await expect(bookkeepers.getByText(bo)).toHaveCount(0);
  const removals = page.getByRole("region", { name: "Recent removals" });
  await expect(removals.getByRole("listitem").filter({ hasText: bo })).toContainText("Handed the books to Cy");

  // From the person's page: unticking a role and saving asks too.
  await giveRole(boEmail, "bookkeeper");
  await removals.getByRole("link", { name: `${bo} Bookkeeper` }).first().click();
  await page.getByRole("checkbox", { name: "Bookkeeper" }).uncheck();
  await page.getByRole("button", { name: "Save roles" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Reason").fill("Back off the books");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Roles saved.")).toBeVisible();
  const history = page.getByRole("heading", { name: "Role history" }).locator("..");
  await expect(history).toContainText("Back off the books");
  await expect(history).toContainText("Handed the books to Cy");
  await expect(history).toContainText("by Rae Remover");
});

test("ticking an admin's team puts them in its email group, and unticking takes them out", async ({ page, request }) => {
  const rae = newEmail();
  await signIn(page, request, rae);
  await setName(rae, "Rae", `Zq${crypto.randomUUID().slice(0, 8)}`);
  await giveRole(rae, "full");
  // Only the Organizing Team's own people change who's on it.
  await withDb((sql) => sql`update public.admin_permissions set teams = '{organizing}' where profile_id = (select id from auth.users where email = ${rae})`);
  const cyEmail = newEmail();
  const cy = `Cy ${crypto.randomUUID().slice(0, 8)}`;
  await createAccount(cyEmail);
  await setName(cyEmail, cy, "Tester");
  const invited = newEmail();

  const groupHas = async (group: string, email: string, count: number) => {
    await page.goto("/admin/inbox/settings/groups");
    await page.getByRole("link", { name: new RegExp(group) }).click();
    await expect(page.getByText("kept up to date for you")).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete group" })).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: email })).toHaveCount(count);
  };

  // Someone new is invited straight onto a team.
  await page.goto("/admin/team");
  await page.locator("html[data-hydrated]").waitFor();
  const admins = page.getByRole("region", { name: "Admin", exact: true });
  await admins.getByRole("button", { name: "+ Add Admin" }).click();
  await admins.getByLabel("Their email").fill(invited);
  const addForm = admins.locator("#add-full");
  await addForm.getByText("No team").click();
  await addForm.getByLabel("Organizing Team").check();
  await addForm.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/^Invited\./)).toBeVisible();
  const row = admins.getByRole("listitem").filter({ hasText: invited });
  const teams = row.locator("summary");
  await expect(teams).toContainText(/: Organizing Team/);
  await expect(teams).not.toContainText("Tech Team");
  // Nothing to tick, or to click by accident, until it's opened.
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  await groupHas("Limicon Organizing Team", invited, 1);
  await groupHas("Limicon Tech Team", invited, 0);

  // Moved to the other team from the Team page.
  await page.goto("/admin/team");
  await page.locator("html[data-hydrated]").waitFor();
  await teams.click();
  await row.getByLabel("Organizing Team").uncheck();
  await row.getByLabel("Tech Team").check();
  await row.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText("Teams saved.")).toBeVisible();
  await groupHas("Limicon Organizing Team", invited, 0);
  await groupHas("Limicon Tech Team", invited, 1);

  // From the Users list, the teams open up once Admin is ticked.
  await page.goto(`/admin/users?q=${encodeURIComponent(cyEmail)}`);
  await page.locator("html[data-hydrated]").waitFor();
  const user = page.getByRole("row").filter({ hasText: cyEmail });
  await user.getByText("Change", { exact: true }).click();
  await expect(user.getByText("No team")).toHaveCount(0);
  await user.getByRole("checkbox", { name: "Admin", exact: true }).check();
  await user.getByText("No team").click();
  await user.getByLabel("Tech Team").check();
  await user.getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByText(/^Roles saved/)).toBeVisible();
  await expect(user.getByText("Tech Team").first()).toBeVisible();
  await groupHas("Limicon Tech Team", cyEmail, 1);
  await withDb(async (sql) => {
    await sql`delete from public.admin_invitations where email = ${invited}`;
    await sql`update public.admin_permissions set teams = '{}' where profile_id = (select id from auth.users where email = ${cyEmail})`;
  });
});
