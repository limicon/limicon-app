import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectNews, giveTicket, newEmail, setName, signIn, withDb } from "./support";

/** A one-pixel GIF. */
const gif = {
  name: "wave.gif",
  mimeType: "image/gif",
  buffer: Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
};

async function addPicture(page: Page, within: Locator) {
  const chooser = page.waitForEvent("filechooser");
  await within.getByRole("button", { name: "Add a picture or GIF" }).click();
  await (await chooser).setFiles(gif);
  await expect(within.getByRole("img", { name: "Your picture" })).toBeVisible();
}

test("members react to posts and comments with any emoji, and comment with a GIF", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", "Lovelace");
  const body = `Reacted to ${crypto.randomUUID()}`;
  const postId = await withDb(async (sql) => {
    const [post] = await sql<{ id: string }[]>`
      insert into public.community_posts (author_id, body) select id, ${body} from auth.users where email = ${ada} returning id
    `;
    return post!.id;
  });
  await page.goto(`/members/community?post=${postId}`);
  await page.locator("html[data-hydrated]").waitFor();
  const post = page.locator(`#post-${postId}`);
  const bar = (about: string) => ({
    choose: post.getByRole("button", { name: `Choose a reaction to ${about}` }),
    summary: (text: string) => post.getByRole("button", { name: `Reactions to ${about}: ${text}. See who reacted` }),
  });

  // A reaction shows before it's saved, so wait for the server's answer before reloading.
  const saved = (emoji: string) =>
    page.waitForResponse((response) => response.request().method() === "POST" && (response.request().postData() ?? "").includes(encodeURIComponent(emoji)));

  // Like, then love instead, then take it back.
  const onPost = bar("Ada Lovelace's post");
  await post.getByRole("button", { name: "Like Ada Lovelace's post" }).click();
  await expect(onPost.summary("👍 1")).toBeVisible();
  await onPost.choose.click();
  const menu = post.getByRole("group", { name: "Reactions" });
  for (const name of ["Like", "Love", "Wow", "Clap", "High five"]) {
    await expect(menu.getByRole("button", { name, exact: true })).toBeVisible();
  }
  const loved = saved("❤️");
  await menu.getByRole("button", { name: "Love", exact: true }).click();
  expect((await loved).ok()).toBe(true);
  await expect(onPost.summary("❤️ 1")).toBeVisible();
  await page.reload();
  await page.locator("html[data-hydrated]").waitFor();
  await onPost.summary("❤️ 1").click();
  const who = page.getByRole("dialog", { name: "Reactions" });
  await expect(who.getByRole("listitem")).toContainText("Ada Lovelace");
  await who.getByRole("button", { name: "Close" }).click();
  await post.getByRole("button", { name: /^Love ❤️: take back/ }).click();
  await expect(onPost.summary("❤️ 1")).toHaveCount(0);

  // A comment that's only a GIF, sent with Enter, and any emoji on it.
  const write = post.locator("form").filter({ has: page.getByRole("textbox", { name: "Write a comment" }) });
  await addPicture(page, write);
  await write.getByRole("textbox", { name: "Write a comment" }).click();
  await page.keyboard.press("Enter");
  const comment = post.locator('[id^="comment-"]');
  await expect(comment.getByRole("img", { name: /^Picture from Ada Lovelace/ })).toBeVisible();
  await expect(write.getByRole("img", { name: "Your picture" })).toHaveCount(0);
  const onComment = bar("Ada Lovelace's comment");
  await onComment.choose.click();
  await comment.getByRole("button", { name: "All emojis" }).click();
  await comment.getByLabel("Search emojis").fill("seedling");
  const seedling = saved("🌱");
  await comment.getByRole("button", { name: "seedling", exact: true }).click();
  expect((await seedling).ok()).toBe(true);
  await expect(onComment.summary("🌱 1")).toBeVisible();
  await page.reload();
  await expect(onComment.summary("🌱 1")).toBeVisible();

  // Something that isn't one emoji is refused.
  const refused = await page.request.post("/members/community", {
    form: { intent: "react", target: "post", id: postId, emoji: "not an emoji" },
    headers: { Origin: new URL(page.url()).origin },
  });
  expect(refused.status()).toBe(400);
});

test("members react to Announcements posts and comments, and comment with a GIF", async ({ page, request }) => {
  const ada = newEmail();
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", "Lovelace");
  const title = `Reacted news ${crypto.randomUUID().slice(0, 8)}`;
  await withDb((sql) => sql`
    insert into public.update_posts (author_id, title, body)
    select id, ${title}, '{"type":"doc","content":[]}'::jsonb from auth.users where email = ${ada}
  `);
  await page.goto("/members/updates");
  await page.locator("html[data-hydrated]").waitFor();
  const post = page.getByRole("article", { name: title });
  await post.getByRole("button", { name: `Choose a reaction to ${title}` }).click();
  await post.getByRole("button", { name: "Clap", exact: true }).click();
  await expect(post.getByRole("button", { name: `Reactions to ${title}: 👏 1. See who reacted` })).toBeVisible();

  // A comment that's only a GIF, sent with Enter.
  const write = post.locator("form").filter({ has: page.getByRole("combobox", { name: `Comment on ${title}` }) });
  await addPicture(page, write);
  await write.getByRole("combobox").click();
  await page.keyboard.press("Enter");
  const comment = post.locator('[id^="comment-"]').filter({ has: page.getByRole("link", { name: "Ada Lovelace" }) });
  await expect(comment.getByRole("img", { name: /^Picture from Ada Lovelace/ })).toBeVisible();
  const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/members/updates"));
  await comment.getByRole("button", { name: "Like Ada Lovelace's comment" }).click();
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await post.getByRole("button", { name: "View comments (1)" }).click();
  await expect(comment.getByRole("button", { name: "Reactions to Ada Lovelace's comment: 👍 1. See who reacted" })).toBeVisible();
  await expect(post.getByRole("button", { name: `Reactions to ${title}: 👏 1. See who reacted` })).toBeVisible();
});

test("a group chat and its pictures are only for the people in it, not other members or admins", async ({ page, request, browser }) => {
  // Three people sign in.
  test.slow();
  const run = crypto.randomUUID().slice(0, 6);
  const [ada, grace, admin] = [newEmail(), newEmail(), newEmail()];
  await signIn(page, request, ada);
  await giveTicket(ada);
  await setName(ada, "Ada", `Love${run}`);
  const join = async (email: string, first: string, last: string) => {
    const context = await browser.newContext();
    const other = await context.newPage();
    await signIn(other, request, email);
    await giveTicket(email);
    await setName(email, first, last);
    return { context, other };
  };
  const { context: graceContext, other: gracePage } = await join(grace, "Grace", `Hopper${run}`);
  const { context: adminContext, other: adminPage } = await join(admin, "Lin", `Admin${run}`);
  await withDb((sql) => sql`insert into public.admin_permissions (profile_id, permission) select id, 'full' from auth.users where email = ${admin}`);

  await page.goto("/members");
  await page.locator("html[data-hydrated]").waitFor();
  await page.getByRole("button", { name: "Chats", exact: true }).click();
  await page.getByRole("button", { name: "New group chat" }).click();
  const start = page.getByRole("dialog", { name: "New group chat" });
  await start.getByLabel("Group name").fill(`Gardeners ${run}`);
  await start.getByRole("searchbox", { name: "Add people" }).fill(`Hopper${run}`);
  await start.getByRole("button", { name: `Grace Hopper${run}` }).click();
  await start.getByRole("button", { name: "Start group chat" }).click();
  await expect(page.getByRole("heading", { name: `Gardeners ${run}`, level: 1 })).toBeVisible();
  await expect(start).toBeHidden();
  await expect(page.getByRole("log")).toContainText(`You started the group with Grace Hopper${run}`);

  const box = page.locator("form").filter({ has: page.getByRole("textbox", { name: `Message Gardeners ${run}` }) });
  await addPicture(page, box);
  await box.getByRole("button", { name: "Send" }).click();
  const sent = page.getByRole("log").getByRole("img", { name: /^Picture from you/ });
  await expect(sent).toBeVisible();
  const picture = (await sent.getAttribute("src"))!;
  const groupUrl = page.url();
  const messageId = (await withDb((sql) => sql<{ id: string }[]>`
    select m.id::text as id from public.chat_messages m where m.image_key = ${`chat/${picture.split("/").at(-1)}`}
  `))[0]!.id;

  // Grace sees it, with who sent it.
  await gracePage.goto("/members/chats");
  await gracePage.getByRole("link", { name: new RegExp(`Gardeners ${run}`) }).click();
  await expect(gracePage.getByRole("log").getByText(`Ada Love${run}`, { exact: true })).toBeVisible();
  await expect(gracePage.getByRole("log").getByRole("img", { name: /^Picture from Ada/ })).toBeVisible();
  expect((await gracePage.request.get(picture)).status()).toBe(200);

  // Grace reacts. The pop-up isn't cut off by the list, and Ada's open chat shows it without reloading.
  await gracePage.locator("html[data-hydrated]").waitFor();
  await gracePage.getByRole("button", { name: `Choose a reaction to Ada Love${run}'s message` }).click();
  const menu = gracePage.getByRole("group", { name: "Reactions" });
  await menu.getByRole("button", { name: "All emojis" }).click();
  await expect(menu.getByRole("group", { name: "Skin tone" })).toBeInViewport();
  await menu.getByRole("button", { name: "High five", exact: true }).click();
  const reacted = page.getByRole("button", { name: "Reactions to your message: ✋ 1. See who reacted" });
  await expectNews(page, () => expect(reacted).toBeVisible({ timeout: 1000 }));
  await reacted.click();
  const who = page.getByRole("dialog", { name: "Reactions" });
  await expect(who.getByRole("listitem")).toContainText(`Grace Hopper${run}`);
  await who.getByRole("button", { name: "Close" }).click();

  // An admin outside the group can't open it or its picture, at either address, or send the picture on.
  const turnedAway = async () => {
    const response = await adminPage.request.get(groupUrl, { maxRedirects: 0 });
    expect([response.status(), response.headers().location]).toEqual([302, "/members/chats"]);
  };
  await turnedAway();
  expect((await adminPage.request.get(picture)).status()).toBe(404);
  expect((await adminPage.request.get(`/media/${picture.split("/").at(-1)}`)).status()).toBe(404);
  expect((await adminPage.request.get(`/media/chat%2F${picture.split("/").at(-1)}`)).status()).toBe(404);
  const [graceId] = await withDb((sql) => sql<{ id: string }[]>`select id from auth.users where email = ${grace}`);
  await adminPage.request.post(`/members/chats/${graceId!.id}`, {
    form: { imageKey: `chat/${picture.split("/").at(-1)}`, doc: "" },
    headers: { Origin: new URL(page.url()).origin },
  });
  const stolen = await withDb((sql) => sql`
    select 1 from public.chat_messages m join auth.users u on u.id = m.sender_id where u.email = ${admin}
  `);
  expect(stolen).toHaveLength(0);

  // Nor see who reacted, or react.
  const reactors = async () => (await (await adminPage.request.get(`/members/chats/reactions?message=${messageId}`)).json()).people;
  expect(await reactors()).toEqual([]);
  await adminPage.request.post(groupUrl, {
    form: { intent: "react", message: messageId, emoji: "😮" },
    headers: { Origin: new URL(page.url()).origin },
    maxRedirects: 0,
  });
  expect(await withDb((sql) => sql`select reaction from public.chat_message_reactions where message_id = ${messageId}`)).toEqual([{ reaction: "✋" }]);

  // Added now, Lin sees only what's said from here on.
  await page.getByRole("button", { name: "2 people" }).click();
  const details = page.getByRole("dialog", { name: "Group details" });
  await details.getByRole("searchbox", { name: "Add people" }).fill(`Admin${run}`);
  await details.getByRole("button", { name: `Lin Admin${run}` }).click();
  await details.getByRole("button", { name: "Add to group" }).click();
  await expect(details.getByRole("heading", { name: "People (3)" })).toBeVisible();
  await adminPage.goto(groupUrl);
  await expect(adminPage.getByRole("log")).toContainText(`added Lin Admin${run}`);
  await expect(adminPage.getByRole("log").getByRole("img", { name: /^Picture/ })).toHaveCount(0);
  expect((await adminPage.request.get(picture)).status()).toBe(404);
  expect(await reactors()).toEqual([]);

  // Removed, Lin can't read it any more. Grace leaves by choice.
  page.on("dialog", (dialog) => dialog.accept());
  await details.getByRole("button", { name: `Remove Lin Admin${run}` }).click();
  await expect(details.getByRole("heading", { name: "People (2)" })).toBeVisible();
  await turnedAway();
  // Lin still had it open, and its check for new messages takes Lin to their chats.
  await expectNews(adminPage, () => expect(adminPage).toHaveURL(/\/members\/chats$/, { timeout: 1000 }));
  gracePage.on("dialog", (dialog) => dialog.accept());
  await gracePage.getByRole("button", { name: /^\d people$/ }).click();
  await gracePage.getByRole("button", { name: "Leave group" }).click();
  await expect(gracePage.getByText("No chats yet.")).toBeVisible();
  expect((await gracePage.request.get(picture)).status()).toBe(404);

  await graceContext.close();
  await adminContext.close();
});
