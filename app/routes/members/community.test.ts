import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

/** Text as the editor posts it, in bold when `marks` says so. */
const words = (text: string, ...marks: string[]) =>
  JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) }] }] });
const picture = (ext = "png") => `${crypto.randomUUID()}.${ext}`;
const PAGE = "/members/community";
const ROUTE = "routes/members/community";
const EVERYONE_PROBLEM = "Only admins can tag @everyone. Remove it, or mention people by name.";

const send = (app: TestApp, who: Person, intent: string, fields: Record<string, string | string[]> = {}) => app.as(who).post(PAGE, { intent, ...fields });

/** Posts as `who`, and answers with the post's row. */
async function posted(app: TestApp, who: Person, text: string, fields: Record<string, string | string[]> = {}) {
  expect((await send(app, who, "post", { doc: words(text), ...fields })).actionData).toEqual({ ok: true, intent: "post" });
  const [row] = await app.db`select * from public.community_posts where author_id = ${who.id} and body = ${text}`;
  return row!;
}

async function commented(app: TestApp, who: Person, postId: string, text: string, fields: Record<string, string | string[]> = {}) {
  expect((await send(app, who, "comment", { id: postId, doc: words(text), ...fields })).actionData).toEqual({ ok: true, intent: "comment" });
  const [row] = await app.db`select * from public.community_comments where author_id = ${who.id} and body = ${text}`;
  return row!;
}

describe("posting in Community", () => {
  test("saves the words, their formatting and a background, and shows them to other members", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member()];
    expect((await send(app, ada, "post", { doc: words("Bold news", "bold"), background: "teal" })).actionData).toEqual({ ok: true, intent: "post" });
    const [post] = await app.db`select id, body, body_doc, background from public.community_posts where author_id = ${ada.id}`;
    expect(post).toMatchObject({ body: "Bold news", background: "teal", body_doc: { content: [{ content: [{ text: "Bold news", marks: [{ type: "bold" }] }] }] } });

    const page = await app.as(grace).get(`${PAGE}?post=${post!.id}`);
    expect(page.text).toContain("Ada Example");
    expect(page.html).toContain("<strong>Bold news</strong>");
  }));

  test("refuses a post without words, one that's too long, and a picture that isn't one of ours", () => inApp(async (app) => {
    const ada = await app.member();
    const problems = [
      [{ doc: words("   ") }, "Write something to post."],
      [{ doc: "not a document" }, "Write something to post."],
      [{ doc: words(""), imageKey: picture() }, "Write something to post."],
      [{ doc: words("x".repeat(100_000)) }, expect.stringMatching(/^Keep it to [\d,]+ characters\.$/)],
      [{ doc: words("Look"), imageKey: "https://elsewhere.example/cat.png" }, "Upload the photo again."],
      [{ doc: words("Look"), imageKey: `chat/${picture()}` }, "Upload the photo again."],
    ] as const;
    for (const [fields, problem] of problems) expect((await send(app, ada, "post", fields)).actionData).toEqual({ ok: false, intent: "post", problem });
    expect(await app.db`select 1 from public.community_posts where author_id = ${ada.id}`).toHaveLength(0);
  }));

  test("drops a background that's unknown, beside a photo, or behind a long post", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await posted(app, ada, "Unknown", { background: "plaid" })).background).toBeNull();
    expect((await posted(app, ada, "Photo", { background: "teal", imageKey: picture() })).background).toBeNull();
    expect((await posted(app, ada, "long ".repeat(60).trim(), { background: "teal" })).background).toBeNull();
  }));

  test("only admins tag @everyone, which tells every current member", () => inApp(async (app) => {
    const [ada, boss] = [await app.member(), await app.admin()];
    for (const text of ["Hi @everyone", "HI @EVERYONE"]) {
      expect((await send(app, ada, "post", { doc: words(text) })).actionData).toEqual({ ok: false, intent: "post", problem: EVERYONE_PROBLEM });
    }
    const helper = await app.helper(["updates"]);
    expect((await send(app, helper, "post", { doc: words("Hi @everyone") })).actionData).toMatchObject({ ok: false, problem: EVERYONE_PROBLEM });

    const post = await posted(app, boss, "Hello @everyone");
    expect(await app.db`select kind from public.notifications where post_id = ${post.id} and recipient_id = ${ada.id}`).toEqual([{ kind: "everyone" }]);
    expect(await app.db`select 1 from public.notifications where post_id = ${post.id} and recipient_id = ${boss.id}`).toHaveLength(0);
  }));

  test("tells the people it names, unless they aren't members or their name isn't in the text", () => inApp(async (app) => {
    const ada = await app.member();
    const [grace, lin, former] = [await app.member({ first: "Grace", last: "H" }), await app.member({ first: "Lin", last: "T" }), await app.person({ first: "Old", last: "Friend" })];
    const post = await posted(app, ada, "Thanks @Grace H and @Old Friend", { mention: [grace.id, lin.id, former.id, "nonsense"] });
    expect(post.mentions).toEqual([{ id: grace.id, name: "Grace H" }]);
    expect(await app.db`select recipient_id, kind from public.notifications where post_id = ${post.id}`).toEqual([{ recipient_id: grace.id, kind: "mention" }]);
  }));
});

describe("changing posts and comments", () => {
  test("nobody edits someone else's post or comment, admins included", () => inApp(async (app) => {
    const [ada, eve, boss] = [await app.member(), await app.member(), await app.admin()];
    const post = await posted(app, ada, "Ada's post");
    const comment = await commented(app, ada, post.id, "Ada's comment");
    for (const who of [eve, boss]) {
      await send(app, who, "edit-post", { id: post.id, doc: words("Changed") });
      await send(app, who, "edit-comment", { id: comment.id, doc: words("Changed") });
    }
    expect(await app.db`select body, edited_at from public.community_posts where id = ${post.id}`).toEqual([{ body: "Ada's post", edited_at: null }]);
    expect(await app.db`select body, edited_at from public.community_comments where id = ${comment.id}`).toEqual([{ body: "Ada's comment", edited_at: null }]);
  }));

  test("members delete their own, admins delete anyone's, and other members and helpers can't", () => inApp(async (app) => {
    const [ada, eve, helper, boss] = [await app.member(), await app.member(), await app.helper(["updates", "email"]), await app.admin()];
    const post = await posted(app, ada, "Ada's post");
    const comment = await commented(app, ada, post.id, "Ada's comment");
    const left = async () => [
      (await app.db`select 1 from public.community_posts where id = ${post.id}`).length,
      (await app.db`select 1 from public.community_comments where id = ${comment.id}`).length,
    ];
    for (const who of [eve, helper]) {
      await send(app, who, "delete-comment", { id: comment.id });
      await send(app, who, "delete-post", { id: post.id });
    }
    expect(await left()).toEqual([1, 1]);
    await send(app, boss, "delete-comment", { id: comment.id });
    expect(await left()).toEqual([1, 0]);
    await send(app, ada, "delete-post", { id: post.id });
    expect(await left()).toEqual([0, 0]);
  }));

  test("an edited post says so, keeps its photo, and needs words", () => inApp(async (app) => {
    const ada = await app.member();
    const imageKey = picture();
    const post = await posted(app, ada, "First words", { imageKey });
    expect((await send(app, ada, "edit-post", { id: post.id, doc: words("") })).actionData).toEqual({
      ok: false, intent: "edit-post", problem: "A post needs some words. To remove it, delete it instead.",
    });
    expect((await send(app, ada, "edit-post", { id: post.id, doc: words("Hi @everyone") })).actionData).toMatchObject({ ok: false, problem: EVERYONE_PROBLEM });
    expect((await send(app, ada, "edit-post", { id: post.id, doc: words("Second words"), background: "teal" })).actionData).toEqual({ ok: true, intent: "edit-post" });
    expect(await app.db`select body, image_key, background from public.community_posts where id = ${post.id}`).toEqual([{ body: "Second words", image_key: imageKey, background: null }]);
    expect((await app.as(ada).get(`${PAGE}?post=${post.id}`)).text).toMatch(/Second words/);
    expect((await app.as(ada).get(`${PAGE}?post=${post.id}`)).text).toContain("· edited");
  }));
});

describe("commenting", () => {
  test("a comment needs words or a picture, and drops the formatting only posts take", () => inApp(async (app) => {
    const ada = await app.member();
    const post = await posted(app, ada, "A post");
    const problems = [
      [{ doc: words("") }, "Write a comment or add a picture first."],
      [{ doc: "", imageKey: "/etc/passwd" }, "Upload the picture again."],
      [{ doc: words("y".repeat(2001)) }, "Keep it to 2,000 characters."],
      [{ doc: words("y".repeat(2001)), imageKey: picture() }, "Keep it to 2,000 characters."],
      [{ doc: words("Hey @everyone") }, EVERYONE_PROBLEM],
    ] as const;
    for (const [fields, problem] of problems) {
      expect((await send(app, ada, "comment", { id: post.id, ...fields })).actionData).toEqual({ ok: false, intent: "comment", problem });
    }
    const comment = await commented(app, ada, post.id, "A comment");
    for (const [fields, problem] of problems) {
      expect((await send(app, ada, "edit-comment", { id: comment.id, ...fields })).actionData).toEqual({ ok: false, intent: "edit-comment", problem });
    }

    const heading = JSON.stringify({ type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Loud" }] }] });
    await send(app, ada, "comment", { id: post.id, doc: heading, imageKey: picture("gif") });
    expect(await app.db`select body_doc from public.community_comments where post_id = ${post.id} and body = 'Loud'`).toEqual([{ body_doc: null }]);
  }));

  test("a comment on a post that's gone, or a reply to a comment on another post, isn't found", () => inApp(async (app) => {
    const ada = await app.member();
    const [post, other] = [await posted(app, ada, "One"), await posted(app, ada, "Two")];
    const elsewhere = await commented(app, ada, other.id, "On two");
    expect((await send(app, ada, "comment", { id: crypto.randomUUID(), doc: words("Hello") })).status).toBe(404);
    expect((await send(app, ada, "comment", { id: post.id, parentId: elsewhere.id, doc: words("Hello") })).status).toBe(404);
    expect(await app.db`select 1 from public.community_comments where post_id = ${post.id}`).toHaveLength(0);
  }));

  test("a reply shows under the comment it answers, and tells whoever wrote that, not the post's author", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" }), await app.member({ first: "Lin" })];
    const post = await posted(app, ada, "A post");
    const comment = await commented(app, grace, post.id, "First");
    const reply = await commented(app, lin, post.id, "Second", { parentId: comment.id });
    const [shown] = (await app.as(ada).get(`${PAGE}?post=${post.id}`)).data(ROUTE).posts;
    expect(shown).toMatchObject({ commentCount: 2, comments: [{ body: "First", replies: [{ body: "Second", authorName: "Lin Example" }] }] });
    expect(await app.db`select recipient_id, kind from public.notifications where comment_id = ${reply.id}`).toEqual([{ recipient_id: grace.id, kind: "reply" }]);
  }));
});

describe("reactions", () => {
  test("a member reacts to a post, changes it and takes it back, and members can see who did", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    const post = await posted(app, ada, "A post");
    const who = async () => (await app.as(ada).get(`${PAGE}/reactions?target=post&id=${post.id}`)).json().people;
    for (const emoji of ["👍", "🦆"]) expect((await send(app, grace, "react", { id: post.id, target: "post", emoji })).actionData).toEqual({ ok: true, intent: "react" });
    expect(await who()).toEqual([{ id: grace.id, name: "Grace Example", avatarKey: null, emoji: "🦆" }]);
    await send(app, grace, "react", { id: post.id, target: "post", emoji: "" });
    expect(await who()).toEqual([]);
  }));

  test("words, two emojis and kinds of post it doesn't know are refused", () => inApp(async (app) => {
    const ada = await app.member();
    const post = await posted(app, ada, "A post");
    for (const fields of [{ target: "post", emoji: "rude" }, { target: "post", emoji: "👍👍" }, { target: "discussion-post", emoji: "👍" }, { emoji: "👍" }]) {
      expect((await send(app, ada, "react", { id: post.id, ...fields } as Record<string, string>)).status).toBe(400);
    }
    for (const query of ["target=post&id=1", `target=discussion-post&id=${post.id}`, `id=${post.id}`]) {
      expect((await app.as(ada).get(`${PAGE}/reactions?${query}`)).status).toBe(404);
    }
  }));
});

describe("reporting", () => {
  test("a report reaches admins, shows as reported to its sender only, and isn't for one's own post", () => inApp(async (app) => {
    const [ada, eve, grace, boss] = [await app.member(), await app.member(), await app.member(), await app.admin()];
    const post = await posted(app, ada, "Rude words");
    const comment = await commented(app, ada, post.id, "Ruder words");
    expect((await send(app, ada, "report-post", { id: post.id })).actionData).toEqual({ ok: false, intent: "report-post", problem: "That post isn't here any more." });
    expect((await send(app, eve, "report-comment", { id: crypto.randomUUID() })).actionData).toEqual({ ok: false, intent: "report-comment", problem: "That comment isn't here any more." });

    for (const [intent, id] of [["report-post", post.id], ["report-comment", comment.id]]) expect((await send(app, eve, intent, { id })).actionData).toEqual({ ok: true, intent });
    expect(await app.db`select kind, subject_id, body from public.community_reports where reporter_id = ${eve.id} order by kind`).toEqual([
      { kind: "comment", subject_id: ada.id, body: "Ruder words" }, { kind: "post", subject_id: ada.id, body: "Rude words" },
    ]);
    expect(await app.db`select 1 from public.notifications where recipient_id = ${boss.id} and kind = 'report'`).toHaveLength(2);
    expect(await app.db`select 1 from public.notifications where recipient_id = ${ada.id} and kind = 'report'`).toHaveLength(0);

    const seenBy = async (who: Person) => {
      const [shown] = (await app.as(who).get(`${PAGE}?post=${post.id}`)).data(ROUTE).posts;
      return [shown.reportedByViewer, shown.comments[0].reportedByViewer];
    };
    expect(await seenBy(eve)).toEqual([true, true]);
    expect(await seenBy(grace)).toEqual([false, false]);
    expect(await seenBy(ada)).toEqual([false, false]);
  }));
});

test("an action without a post, or one Community doesn't have, is refused", () => inApp(async (app) => {
  const ada = await app.member();
  for (const id of ["", "12"]) expect((await send(app, ada, "delete-post", { id })).status).toBe(404);
  expect((await send(app, ada, "pin-post", { id: crypto.randomUUID() })).status).toBe(400);
}));

describe("reading Community", () => {
  test("searches posts, comments and authors, taking % and _ as typed", () => inApp(async (app) => {
    const ada = await app.member();
    const run = crypto.randomUUID().slice(0, 8);
    await posted(app, ada, `${run} grows 100% oats`);
    const second = await posted(app, ada, `${run} grows rye`);
    await commented(app, ada, second.id, `${run}_note`);
    const found = async (q: string) => {
      const page = await app.as(ada).get(`${PAGE}?q=${encodeURIComponent(q)}`);
      return { bodies: page.data(ROUTE).posts.map((p: { body: string }) => p.body).sort(), text: page.text };
    };
    const both = await found(run);
    expect(both.bodies).toEqual([`${run} grows 100% oats`, `${run} grows rye`]);
    expect(both.text).toContain(`2 posts mention “${run}”`);
    expect((await found(`${run} grows 100%`)).bodies).toEqual([`${run} grows 100% oats`]);
    expect((await found(`${run}%rye`)).bodies).toEqual([]);
    expect((await found(`${run}_note`)).bodies).toEqual([`${run} grows rye`]);
    expect((await found(`${run}%rye`)).text).toContain("No posts mention");
  }));

  test("a link to a post that's gone says so, and an address that isn't a post's shows the feed", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await app.as(ada).get(`${PAGE}?post=${crypto.randomUUID()}`)).text).toContain("That post isn't here any more.");
    const page = await app.as(ada).get(`${PAGE}?post=1&before=yesterday&sort=sideways`);
    expect(page.data(ROUTE)).toMatchObject({ postId: null, paged: false, sort: "activity", tab: "posts" });
  }));

  test("pages to older posts from a date, keeping the search and order in the link", () => inApp(async (app) => {
    const ada = await app.member();
    const run = crypto.randomUUID().slice(0, 8);
    await app.db`
      insert into public.community_posts (author_id, body, created_at)
      select ${ada.id}, ${run} || ' post ' || n, '2001-01-01'::timestamptz + n * interval '1 day' from generate_series(1, 31) n
    `;
    const first = await app.as(ada).get(`${PAGE}?q=${run}&sort=newest`);
    const link = /href="([^"]*before=[^"]*)"/.exec(first.html)![1]!.replaceAll("&amp;", "&");
    expect(new URL(link, "http://x").searchParams.get("sort")).toBe("newest");
    const next = await app.as(ada).get(link);
    expect(next.data(ROUTE)).toMatchObject({ hasMore: false, paged: true, query: run, posts: [{ body: `${run} post 1` }] });
  }));

  test("the Photos tab opens each photo on its post, and pages from a photo's time", () => inApp(async (app) => {
    const ada = await app.member({ first: "Ada" });
    const [onPost, onComment] = [picture(), picture("jpg")];
    const post = await posted(app, ada, "A photo", { imageKey: onPost });
    const comment = await commented(app, ada, post.id, "Another", { imageKey: onComment });
    // The year 1900 is before anyone else's.
    await app.db`update public.community_posts set created_at = '1900-01-01T00:00:00Z' where id = ${post.id}`;
    await app.db`update public.community_comments set created_at = '1900-01-02T00:00:00Z' where id = ${comment.id}`;
    const page = await app.as(ada).get(`${PAGE}?tab=photos&before=1900-01-03T00:00:00Z`);
    expect(page.data(ROUTE).photos.map((p: { imageKey: string }) => p.imageKey)).toEqual([onComment, onPost]);
    expect(page.html).toContain(`href="/members/community?post=${post.id}#comment-${comment.id}"`);
    const older = await app.as(ada).get(`${PAGE}?tab=photos&before=1900-01-02T00:00:00Z`);
    expect(older.data(ROUTE).photos.map((p: { imageKey: string }) => p.imageKey)).toEqual([onPost]);
  }));
});

test("names suggested after @ are current members', without their emails", () => inApp(async (app) => {
  const ada = await app.member();
  const run = `Zq${crypto.randomUUID().slice(0, 6)}`;
  const grace = await app.member({ first: "Grace", last: run });
  await app.person({ first: "Former", last: run });
  const gone = await app.member({ first: "Gone", last: run });
  await app.db`update public.profiles set deactivated_at = now() where id = ${gone.id}`;
  const suggest = async (q: string) => {
    const page = await app.as(ada).get(`${PAGE}/mentions?q=${encodeURIComponent(q)}`);
    expect(page.headers.get("Cache-Control")).toBe("no-store");
    return page.json().people;
  };
  expect(await suggest(run.toLowerCase())).toEqual([{ id: grace.id, name: `Grace ${run}`, avatarKey: null }]);
  expect(await suggest("")).toEqual([]);
  // Taken as typed, never as a pattern.
  expect(await suggest(`${run[0]}.*`)).toEqual([]);
  expect(await suggest("(")).toEqual([]);
}));
