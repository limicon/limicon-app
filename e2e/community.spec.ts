import { expect, test } from "@playwright/test";

import { createAccount, giveTicket, newEmail, setName, signIn, withDb } from "./support";

test("All members has one search bar for finding people, with no keyword list", async ({ page, request }) => {
  const ada = newEmail();
  const grace = newEmail();
  await createAccount(grace);
  await giveTicket(grace);
  const surname = `Soilworth${crypto.randomUUID().slice(0, 6)}`;
  await setName(grace, "Grace", surname);
  await withDb((sql) => sql`
    insert into public.profile_keywords (profile_id, kind, keyword, key, position)
    select id, 'skill', 'Regenerative farming', 'regenerative farming', 0 from auth.users where email = ${grace}
  `);
  // Signing in makes the account: Supabase can't send a link to one inserted straight into auth.users.
  await signIn(page, request, ada);
  await giveTicket(ada);

  await page.goto("/members/people");
  await expect(page.getByRole("heading", { name: "Skills and interests members share" })).toHaveCount(0);
  await expect(page.getByRole("search")).toContainText("best match first");
  await page.getByLabel("Find people").fill(surname);
  await page.getByRole("button", { name: "Find matches" }).click();

  // The e2e Worker has no Claude API key, so the search falls back to matching words.
  await expect(page.getByText("AI matching isn’t switched on yet")).toBeVisible();
  await expect(page.getByRole("link", { name: `Grace ${surname}` })).toBeVisible();
});

test("an edited comment keeps its earlier versions, each with its date", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", "Lovelace");
  const body = `Versioned post ${crypto.randomUUID()}`;
  const { postId, commentId } = await withDb(async (sql) => {
    const [post] = await sql<{ id: string }[]>`
      insert into public.community_posts (author_id, body) select id, ${body} from auth.users where email = ${ada} returning id
    `;
    const [comment] = await sql<{ id: string }[]>`
      insert into public.community_comments (post_id, author_id, body, created_at)
      select ${post!.id}, id, 'First thoughts', now() - interval '1 day' from auth.users where email = ${ada}
      returning id
    `;
    return { postId: post!.id, commentId: comment!.id };
  });
  await page.goto(`/members/community?post=${postId}`);

  const comment = page.locator(`#comment-${commentId}`);
  for (const next of ["Second thoughts", "Third thoughts"]) {
    await comment.getByRole("button", { name: "Edit", exact: true }).click();
    await comment.getByLabel("Your comment").fill(next);
    await comment.getByRole("button", { name: "Save" }).click();
    await expect(comment.getByText(next)).toBeVisible();
  }

  const history = page.getByRole("button", { name: /^edited / });
  await expect(history).toHaveAttribute("aria-expanded", "false");
  await history.click();
  const versions = page.getByRole("region", { name: "Earlier versions" });
  await expect(versions).toContainText("Earlier versions (2), newest first");
  await expect(versions.getByRole("listitem").nth(0)).toContainText("Second thoughts");
  await expect(versions.getByRole("listitem").nth(1)).toContainText("First thoughts");
  await expect(versions.getByRole("listitem").nth(1)).toContainText("Written ");
});
