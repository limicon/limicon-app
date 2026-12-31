import { expect, test } from "@playwright/test";

import { giveTicket, newEmail, publishSession, setName, signIn, withDb } from "./support";

test.use({ viewport: { width: 375, height: 812 } });

test("the Tasks page's buttons and rows each open their own page", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  const title = `Phone ${crypto.randomUUID().slice(0, 8)}`;
  await withDb(async (sql) => {
    await sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${email}`;
    await sql`
      with task as (insert into public.admin_tasks (title, created_by) select ${title}, id from auth.users where email = ${email} returning id, created_by)
      insert into public.admin_task_people (task_id, profile_id) select id, created_by from task
    `;
  });
  const open = async () => {
    await page.goto("/admin/tasks");
    await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
    // Safari on iPhones doesn't always position things against a table row.
    await page.addStyleTag({ content: "tr { position: static !important; }" });
  };

  await open();
  await page.getByRole("link", { name: "New task" }).click();
  await expect(page).toHaveURL("/admin/tasks/new");
  await open();
  await page.getByRole("link", { name: "View all tasks" }).click();
  await expect(page).toHaveURL("/admin/tasks?all=1");
  await open();
  const row = page.getByRole("row", { name: title });
  await row.getByRole("combobox", { name: `Status of ${title}` }).click();
  await expect(page).toHaveURL("/admin/tasks");
  // Anywhere else on the row opens the task.
  await row.getByRole("cell").nth(2).click();
  await expect(page).toHaveURL(/\/admin\/tasks\/[0-9a-f-]{36}$/);
  await withDb((sql) => sql`delete from public.admin_tasks where title = ${title}`);
});

test("a profile's projects stay inside the page, however long their words", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await setName(email, "Ada", "Phone");
  const [{ id }] = await withDb((sql) => sql<[{ id: string }]>`select id from auth.users where email = ${email}`);
  await withDb((sql) => sql`
    insert into public.profile_projects (profile_id, position, keywords, description, link)
    values (${id}, 0, 'community garden, food sovereignty', ${`Growing food together ${"verylongword".repeat(8)}`},
      'https://a-very-long-project-name-for-a-small-phone.community-gardens.example.org/')
  `);
  for (const [path, box] of [[`/members/people/${id}`, "section:has(> #projects-heading)"], ["/members/profile", "fieldset:has([name=projectKeywords])"]] as const) {
    await page.goto(path);
    const over = await page.locator(box).evaluate((el) => {
      const edge = el.getBoundingClientRect().right;
      return [...el.querySelectorAll("*")].filter((child) => child.scrollWidth > 0 && !child.closest(".truncate, .sr-only") && child.getBoundingClientRect().right > edge + 0.5).map((child) => child.tagName);
    });
    expect(over, path).toEqual([]);
  }
});

test("the dashboard keeps an announcement until the member opens it", async ({ page, request }) => {
  const email = newEmail();
  await signIn(page, request, email);
  await giveTicket(email);
  await setName(email, "Ada", "Phone");
  const title = `News ${crypto.randomUUID().slice(0, 8)}`;
  const [{ id }] = await withDb((sql) => sql<[{ id: string }]>`
    insert into public.update_posts (title, body) values (${title}, '{"type":"doc","content":[]}') returning id
  `);
  try {
    const box = page.getByRole("region", { name: "Limicon Announcements" });
    for (const _ of [1, 2]) {
      await page.goto("/members");
      await expect(box.getByRole("link", { name: title })).toBeVisible();
    }
    await page.goto(`/members/updates#post-${id}`);
    await page.goto("/members");
    await expect(box.getByRole("link", { name: title })).toBeHidden();
  } finally {
    await withDb((sql) => sql`delete from public.update_posts where id = ${id}`);
  }
});

test("words too long for a line break instead of widening the page or squeezing what's beside them", async ({ page, request }) => {
  test.slow();
  const email = `e2e-${crypto.randomUUID().replaceAll("-", "")}0000@example.com`;
  const word = "Donaudampfschifffahrtselektrizitaetenhauptbetrieb";
  await signIn(page, request, email);
  await giveTicket(email);
  await setName(email, "Wilhelmina-Alexandrina", "Featherstonehaugh");
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const session = await publishSession({ hostEmail: email, title: `Past ${word}`, startsAt: at(1), minutes: 60, timeZone: "America/Toronto" });
  await publishSession({ hostEmail: email, title: "Gathering our neighbors together", startsAt: at(2), minutes: 60, timeZone: "America/Toronto" });
  const id = await withDb(async (sql) => {
    const [{ id }] = await sql<[{ id: string }]>`select id from auth.users where email = ${email}`;
    await sql`insert into public.admin_permissions (profile_id, permission) values (${id}, 'full')`;
    await sql`update public.profiles set headline = ${word}, location = ${word}, business_name = ${word} where id = ${id}`;
    await sql`insert into public.community_posts (author_id, body) values (${id}, ${word})`;
    return id;
  });
  for (const path of ["/members", "/members/schedule", `/members/schedule/${session}`, `/members/host/${session}`, `/admin/sessions/${session}`, "/members/community", "/members/people", `/members/people/${id}`, "/admin/sessions", "/admin/tasks", "/admin/team", "/admin/users"]) {
    for (const width of [320, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const wide = await page.evaluate(async () => {
        await document.fonts.ready;
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
      });
      expect.soft(wide, `${path} fits ${width}px`).toBeLessThanOrEqual(0);
    }
  }
  // Titles beside buttons keep room for their words, on a small phone and beside the menu on a tablet.
  for (const [path, width] of [["/admin/sessions", 320], ["/members/schedule", 768]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    const title = await page.getByRole("heading", { name: "Gathering our neighbors together" }).first().boundingBox();
    expect.soft(title!.width, `${path} at ${width}px`).toBeGreaterThan(140);
  }
});
