import { expect, test } from "@playwright/test";

import { createAccount, expectNews, giveTicket, newEmail, setName, signIn, withDb } from "./support";

test("All members has one Filter bar for finding people, with no keyword list", async ({ page, request }) => {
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
  await expect(page.getByRole("search")).toContainText("fit best first");
  await expect(page.getByLabel("Filter:")).toHaveAttribute("placeholder", "AI-assisted search for better connections");
  await page.getByLabel("Filter:").fill(surname);
  await page.getByRole("button", { name: "Filter" }).click();

  // The e2e Worker has no Claude API key, so the search falls back to matching words.
  await expect(page.getByText("AI matching isn’t switched on yet")).toBeVisible();
  await expect(page.getByRole("link", { name: `Grace ${surname}` })).toBeVisible();


  // Matching isn't set up on the e2e Worker either.
  await page.getByRole("navigation", { name: "Members tabs" }).getByRole("link", { name: "My matches" }).click();
  await expect(page.getByText("There isn’t enough on your profile to match yet.")).toBeVisible();
});

test("members choose how much AI they want on a slider in Settings, and see what each level leaves out", async ({ page, request }) => {
  const ada = newEmail();
  const grace = newEmail();
  await createAccount(grace);
  await giveTicket(grace);
  const surname = `Zq${crypto.randomUUID().slice(0, 8)}`;
  await setName(grace, "Grace", surname);
  await withDb((sql) => sql`
    insert into public.profile_keywords (profile_id, kind, keyword, key, position)
    select id, 'skill', 'Regenerative farming', 'regenerative farming', 0 from auth.users where email = ${grace}
  `);
  await signIn(page, request, ada);
  await giveTicket(ada);
  await page.goto("/members/settings");
  const slider = page.getByLabel("How much do you want to integrate AI into your Limicon experience?");
  await expect(slider).toHaveAttribute("aria-valuetext", "Full integration");
  const features = page.getByRole("list", { name: /What .* includes/ });
  await expect(features.locator("s")).toHaveCount(0);

  // The middle keeps AI search but crosses off everything that reads your profile.
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "Privacy protected");
  await expect(features.locator("s")).toHaveCount(3);
  await expect(features.locator("s").first()).toContainText("can find you");

  // All the way left crosses off everything.
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "No integration");
  await expect(features.locator("s")).toHaveCount(4);
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  // With no AI, the Filter finds whole words only, and there are no matches.
  await page.goto("/members/people");
  await expect(page.getByLabel("Disable AI")).toHaveCount(0);
  await expect(page.getByLabel("Filter:")).toHaveAttribute("placeholder", "Search by exact words");
  await page.getByLabel("Filter:").fill("regenerative");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByText("found without AI")).toBeVisible();
  await expect(page.getByRole("link", { name: `Grace ${surname}` })).toBeVisible();
  await page.getByLabel("Filter:").fill(surname.slice(0, -2));
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByText("No members have those words on their profiles.")).toBeVisible();
  await page.getByRole("navigation", { name: "Members tabs" }).getByRole("link", { name: "My matches" }).click();
  await expect(page.getByRole("heading", { name: "You’re not in My matches" })).toBeVisible();
  await page.getByRole("link", { name: "Go to my AI settings" }).click();
  await expect(page).toHaveURL(/\/members\/settings#ai$/);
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

test("a member reports a comment and a post, and an admin is notified and records how it was addressed", async ({ page, request, browser }) => {
  // Two people sign in.
  test.slow();
  const reporter = newEmail();
  const author = newEmail();
  const admin = newEmail();
  await signIn(page, request, reporter);
  await giveTicket(reporter);
  await setName(reporter, "Ada", "Reporter");
  await createAccount(author);
  await setName(author, "Grace", "Author");
  const body = `Unkind words ${crypto.randomUUID()}`;
  const postBody = `Unkind post ${crypto.randomUUID()}`;
  const { postId, commentId } = await withDb(async (sql) => {
    const [post] = await sql<{ id: string }[]>`
      insert into public.community_posts (author_id, body) select id, ${postBody} from auth.users where email = ${author} returning id
    `;
    const [comment] = await sql<{ id: string }[]>`
      insert into public.community_comments (post_id, author_id, body) select ${post!.id}, id, ${body} from auth.users where email = ${author} returning id
    `;
    return { postId: post!.id, commentId: comment!.id };
  });

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, request, admin);
  await setName(admin, "Lin", "Admin");
  await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${admin}`);

  await page.goto(`/members/community?post=${postId}`);
  await page.locator("html[data-hydrated]").waitFor();
  const conduct = page.getByRole("link", { name: "Code of Conduct (opens in a new tab)", exact: false }).first();
  const [tab] = await Promise.all([page.context().waitForEvent("page"), conduct.click()]);
  await expect(tab.getByRole("heading", { name: "Code of Conduct", level: 1 })).toBeVisible();
  await tab.close();

  const comment = page.locator(`#comment-${commentId}`);
  await comment.getByRole("button", { name: "Report Grace Author's comment" }).click();
  const dialog = page.getByRole("dialog", { name: "Does this comment violate the Code of Conduct?" });
  await expect(dialog).toContainText(body);
  await dialog.getByRole("button", { name: "Yes, submit report" }).click();
  await expect(dialog).toBeHidden();
  await expect(comment.getByText("Reported to the Organizing Team")).toBeVisible();

  // The post is reported on its own, apart from the comment on it.
  const post = page.locator(`#post-${postId}`);
  await post.getByRole("button", { name: "Report Grace Author's post" }).click();
  const postDialog = page.getByRole("dialog", { name: "Does this post violate the Code of Conduct?" });
  await expect(postDialog).toContainText(postBody);
  await postDialog.getByRole("button", { name: "Yes, submit report" }).click();
  await expect(postDialog).toBeHidden();
  await expect(post.getByText("Reported to the Organizing Team")).toHaveCount(2);

  await adminPage.goto("/members");
  await adminPage.locator("html[data-hydrated]").waitFor();
  await adminPage.getByRole("button", { name: /^Notifications, \d+ new$/ }).click();
  // Home's New posts widget links to the same post, so pick the bell's notification by what it says.
  await expect(adminPage.getByRole("link", { name: new RegExp(postBody) }).filter({ hasText: "reported" })).toContainText("Ada Reporter reported a post by Grace Author");
  const notification = adminPage.getByRole("link", { name: new RegExp(body) }).filter({ hasText: "reported" });
  await expect(notification).toContainText("Ada Reporter reported a comment by Grace Author");
  await expect(notification).toContainText("Not addressed yet");
  await notification.click();
  const open = adminPage.getByRole("listitem").filter({ hasText: body });
  await open.getByLabel("How was it addressed?").fill("Spoke with Grace");
  await open.getByLabel("This has been addressed").check();
  await open.getByRole("button", { name: "Save" }).click();

  const row = adminPage.getByRole("row").filter({ hasText: body });
  for (const text of ["Grace Author", "Ada Reporter", "Lin Admin", "Spoke with Grace"]) await expect(row).toContainText(text);
  await expect(open).toHaveCount(0);
  await expect(adminPage.getByRole("row").filter({ hasText: postBody })).toContainText("Not addressed yet");
  await adminPage.goto("/members");
  await adminPage.locator("html[data-hydrated]").waitFor();
  await adminPage.getByRole("button", { name: /^Notifications/ }).click();
  await expect(adminPage.getByRole("link", { name: new RegExp(body) }).filter({ hasText: "reported" })).toContainText("✓ Addressed by Lin Admin on ");
  await adminContext.close();
});

test("posts take formatting and a background, comments take shortcuts and emojis, and the order can change", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", "Lovelace");
  const run = crypto.randomUUID().slice(0, 8);
  await page.goto("/members/community");

  const composer = page.getByRole("form", { name: "Write a post" });
  const write = async (title: string) => {
    await composer.getByRole("textbox", { name: "Your post" }).click();
    await page.keyboard.type(title);
  };
  await write(`First ${run}`);
  await expect(composer.getByTitle("Ocean")).toBeHidden();
  await composer.getByText("Background color", { exact: true }).first().click();
  await composer.getByTitle("Ocean").click();
  await expect(composer.getByText("Background color: Ocean")).toBeVisible();
  await expect(composer.getByText("Add a photo")).toHaveCount(0);
  await composer.getByRole("button", { name: "Post", exact: true }).click();
  const first = page.getByRole("article").filter({ hasText: `First ${run}` });
  await expect(first.locator(".on-background")).toHaveCSS("background-image", /linear-gradient/);

  await composer.getByRole("textbox", { name: "Your post" }).click();
  await composer.getByRole("button", { name: "Heading", exact: true }).click();
  await page.keyboard.type(`Second ${run}`);
  await composer.getByRole("button", { name: "Post", exact: true }).click();
  const second = page.getByRole("article").filter({ hasText: `Second ${run}` });
  await expect(second.getByRole("heading", { name: `Second ${run}` })).toBeVisible();

  await first.getByRole("button", { name: "Comment", exact: true }).click();
  await first.getByRole("textbox", { name: "Write a comment" }).click();
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.type("Bold");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.press("ControlOrMeta+i");
  await page.keyboard.type("Slanted");
  await page.keyboard.press("ControlOrMeta+i");
  await page.keyboard.press("ControlOrMeta+u");
  await page.keyboard.type("Lined");
  await first.getByRole("button", { name: "Add an emoji" }).click();
  await first.getByRole("button", { name: "Insert 🌱" }).click();
  await page.keyboard.press("Enter");
  const comment = first.locator('[id^="comment-"]');
  await expect(comment.locator("strong")).toHaveText("Bold");
  await expect(comment.locator("em")).toHaveText("Slanted");
  await expect(comment.locator("u")).toContainText("Lined");
  await expect(comment).toContainText("🌱");

  // The comment brought the first post back to the top; sorting by newest post puts the second first.
  const ours = page.getByRole("article").filter({ hasText: run });
  await page.reload();
  await expect(ours.first()).toContainText(`First ${run}`);
  await page.getByRole("link", { name: "Sort by newest post" }).click();
  await expect(ours.first()).toContainText(`Second ${run}`);
  await expect(page.getByRole("link", { name: "Sort by recent activity" })).toBeVisible();
});

test("members chat privately from a profile or New chat, and new messages show on the icon", async ({ page, request, browser }) => {
  // Two people sign in, and then one waits for the other's message to be checked for.
  test.slow();
  const ada = newEmail();
  const grace = newEmail();
  const surname = `Hopper${crypto.randomUUID().slice(0, 6)}`;
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", `Love${surname}`);
  const graceContext = await browser.newContext();
  const gracePage = await graceContext.newPage();
  await signIn(gracePage, request, grace);
  await giveTicket(grace);
  await setName(grace, "Grace", surname);

  await page.goto("/members");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "Chats", exact: true }).click();
  await page.getByRole("button", { name: "New chat" }).click();
  await page.getByRole("searchbox", { name: "To" }).fill(surname);
  await page.getByRole("dialog").getByRole("link", { name: `Grace ${surname}` }).click();
  await page.getByRole("textbox", { name: `Message Grace ${surname}` }).click();
  await page.keyboard.type("Hello Grace");
  await page.getByRole("button", { name: "Add an emoji" }).click();
  await page.getByRole("button", { name: "Insert 🌱" }).click();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log")).toContainText("Hello Grace🌱");

  await gracePage.goto("/members");
  await gracePage.locator("html[data-hydrated]").waitFor();
  await gracePage.getByRole("button", { name: "Chats, 1 new" }).click();
  await gracePage.getByRole("link", { name: "View chats" }).click();
  await expect(gracePage.getByRole("button", { name: "New chat" })).toBeVisible();
  await gracePage.getByRole("link", { name: /Hello Grace/ }).click();
  await expect(gracePage.getByRole("log")).toContainText("Hello Grace");
  await expect(gracePage.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
  await gracePage.getByRole("textbox", { name: /^Message Ada/ }).click();
  await gracePage.keyboard.type("Hello Ada");
  await gracePage.getByRole("button", { name: "Send" }).click();

  // Ada's open chat picks it up without reloading.
  await expectNews(page, () => expect(page.getByRole("log")).toContainText("Hello Ada", { timeout: 1000 }));
  await page.getByRole("heading", { level: 1 }).getByRole("link").click();
  await expect(page.getByRole("link", { name: "Message", exact: true })).toHaveAttribute("href", /\/members\/chats\//);
  await graceContext.close();
});
