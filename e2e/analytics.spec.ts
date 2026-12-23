import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, signIn, withDb } from "./support";

test("opening pages records each once, with the view that screen shows, and liking a post records nothing", async ({ page, request }) => {
  // Tests only ever turn it on, so they can run together.
  await withDb((sql) => sql`update public.editions set analytics_on = true where id = (select id from public.editions order by year desc limit 1)`);
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  const postId = await withDb(async (sql) => {
    await sql`update public.profiles set experience = 'immersive', first_name = 'Ada' where id = (select id from auth.users where email = ${email})`;
    const [post] = await sql<{ id: string }[]>`
      insert into public.community_posts (author_id, body) select id, 'Statistics test' from auth.users where email = ${email} returning id
    `;
    return post!.id;
  });
  const recorded = () => withDb((sql) => sql<{ name: string; route: string | null; props: Record<string, string> }[]>`
    select name, route, props from public.analytics_events where profile_id = (select id from auth.users where email = ${email}) order by id
  `);
  const seen = (route: string, props: Record<string, string>) => ({ name: "page_viewed", route, props });

  // The same choice, on a computer and then on a phone, which never shows Immersive.
  await page.goto("/members/content");
  await expect.poll(recorded).toEqual([seen("/members/content", { width: "large", view: "immersive" })]);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`/members/community?post=${postId}`);
  await expect.poll(recorded).toHaveLength(2);

  const liked = page.waitForResponse((response) => response.request().method() === "POST" && !response.url().endsWith("/api/events"));
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await page.getByRole("button", { name: /like/i }).first().click();
  await liked;

  // Choosing a view on the phone says it was a phone.
  await page.goto("/members/settings");
  await expect.poll(recorded).toEqual([
    seen("/members/content", { width: "large", view: "immersive" }),
    seen("/members/community", { width: "small", view: "dreamy" }),
    seen("/members/settings", { width: "small", view: "dreamy" }),
  ]);
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  await page.locator('[data-tour="profile"]').locator("visible=true").getByRole("button").first().click();
  await page.getByText("Change my experience").click();
  await page.getByRole("button", { name: "Simple", exact: true }).click();
  await page.getByRole("button", { name: "Use this view" }).click();
  await expect.poll(async () => (await recorded()).at(-1)).toEqual({ name: "experience_chosen", route: null, props: { width: "small", view: "simple" } });
});
