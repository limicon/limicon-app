import { describe, expect, test } from "vitest";

import { plainToRichText } from "../../lib/rich-text";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const PAGE = "/members/updates";
const ROUTE = "routes/members/updates";
const written = (text: string) => JSON.stringify(plainToRichText(text));
const picture = () => `${crypto.randomUUID()}.png`;

const send = (app: TestApp, who: Person, intent: string, fields: Record<string, string | string[]> = {}) => app.as(who).post(PAGE, { intent, ...fields });

async function posted(app: TestApp, author: Person, title = "News"): Promise<string> {
  const [row] = await app.db<{ id: string }[]>`
    insert into public.update_posts (author_id, title, body) values (${author.id}, ${title}, ${app.db.json(plainToRichText("Words") as never)}) returning id
  `;
  return row!.id;
}

async function commented(app: TestApp, who: Person, postId: string, body: string, fields: Record<string, string> = {}): Promise<string> {
  expect((await send(app, who, "comment", { id: postId, body, ...fields })).actionData).toEqual({ ok: true, intent: "comment" });
  const [row] = await app.db<{ id: string }[]>`select id from public.update_comments where author_id = ${who.id} and body = ${body}`;
  return row!.id;
}

const shown = async (app: TestApp, who: Person, postId: string) =>
  (await app.as(who).get(PAGE)).data(ROUTE).posts.find((post: { id: string }) => post.id === postId);

describe("posting an update", () => {
  test("someone whose role posts updates adds one, which members then see", () => inApp(async (app) => {
    const [poster, ada] = [await app.helper(["updates"], { first: "Grace" }), await app.member()];
    const title = `News ${crypto.randomUUID()}`;
    const page = await app.as(poster).post(`${PAGE}/new`, { title: `  ${title} `, body: written("The doors open soon"), template: "not a template" });
    expect(page.location).toBe(PAGE);
    expect(await app.db`select author_id, template from public.update_posts where title = ${title}`).toEqual([{ author_id: poster.id, template: null }]);
    const seen = await app.as(ada).get(PAGE);
    expect(seen.text).toContain(title);
    expect(seen.text).toContain("The doors open soon");
  }));

  test("one without a title or words, or with a title too long, isn't posted, and says what's missing", () => inApp(async (app) => {
    const poster = await app.helper(["updates"]);
    const cases = [
      [{ title: " ", body: "" }, { title: "Give the post a title.", body: "Write something in the post." }],
      [{ title: "News", body: written("") }, { body: "Write something in the post." }],
      [{ title: "x".repeat(201), body: written("Words") }, { title: "Keep the title to 200 characters." }],
    ] as const;
    for (const [fields, errors] of cases) {
      const page = await app.as(poster).post(`${PAGE}/new`, fields);
      expect(page.status).toBe(400);
      expect(page.actionData.errors).toEqual(errors);
      for (const problem of Object.values(errors)) expect(page.text).toContain(problem);
    }
    expect(await app.db`select 1 from public.update_posts where author_id = ${poster.id}`).toHaveLength(0);
  }));

  test("emails nobody, those who chose it, or every member, as the poster picks", () => inApp(async (app) => {
    const [poster, wants, doesnt, former] = [await app.helper(["updates"]), await app.member(), await app.member(), await app.person()];
    await app.db`update public.profiles set email_notify = '{update_post}', email_notifications = true where id in ${app.db([poster.id, wants.id, former.id])}`;
    await app.db`update public.profiles set email_notify = '{}' where id = ${doesnt.id}`;
    const emailed = async (email: string) => {
      const title = crypto.randomUUID();
      await app.as(poster).post(`${PAGE}/new`, { title, body: written("Words"), email });
      const rows = await app.db<{ id: string }[]>`
        select o.profile_id as id from public.email_outbox o join public.update_posts p on p.id = o.update_post_id
        where p.title = ${title} and o.profile_id in ${app.db([poster.id, wants.id, doesnt.id, former.id])}
      `;
      return rows.map((row) => row.id).sort();
    };
    expect(await emailed("")).toEqual([]);
    expect(await emailed("everyone please")).toEqual([]);
    expect(await emailed("chose")).toEqual([wants.id]);
    expect(await emailed("all")).toEqual([wants.id, doesnt.id].sort());
  }));
});

describe("editing and deleting an update", () => {
  test("its author edits it while their role still posts, and other posters and members can't", () => inApp(async (app) => {
    const [author, poster, ada, boss] = [await app.helper(["updates"]), await app.helper(["updates"]), await app.member(), await app.admin()];
    const id = await posted(app, author, "Draft title");
    const edit = (who: Person, title: string) => app.as(who).post(`${PAGE}/${id}/edit`, { title, body: written("New words") });
    for (const who of [poster, ada]) {
      expect((await app.as(who).get(`${PAGE}/${id}/edit`)).status).toBe(403);
      expect((await edit(who, "Taken over")).status).toBe(403);
    }
    expect((await app.as(author).get(`${PAGE}/${id}/edit`)).data("routes/members/updates-edit")).toMatchObject({ post: { title: "Draft title" } });
    expect((await edit(author, "")).actionData.errors).toEqual({ title: "Give the post a title." });
    expect((await edit(author, "Better title")).location).toBe(PAGE);
    expect(await shown(app, ada, id)).toMatchObject({ title: "Better title", editedAt: expect.any(Date), authorId: author.id });
    expect((await edit(boss, "Best title")).location).toBe(PAGE);

    await app.db`delete from public.admin_permissions where profile_id = ${author.id}`;
    await app.ticket(author);
    expect((await edit(author, "Too late")).status).toBe(403);
    expect((await shown(app, ada, id)).title).toBe("Best title");
  }));

  test("only admins delete one, and an address without a post isn't found", () => inApp(async (app) => {
    const [author, boss] = [await app.helper(["updates"]), await app.admin()];
    const id = await posted(app, author);
    expect((await send(app, author, "delete-post", { id })).status).toBe(403);
    expect(await shown(app, author, id)).toBeTruthy();
    expect((await send(app, boss, "delete-post", { id })).actionData).toEqual({ ok: true, intent: "delete-post" });
    expect(await shown(app, author, id)).toBeUndefined();
    for (const gone of [id, "1"]) expect((await app.as(boss).get(`${PAGE}/${gone}/edit`)).status).toBe(404);
  }));

  test("each person is offered only what they may do", () => inApp(async (app) => {
    const [author, poster, ada, boss] = [await app.helper(["updates"]), await app.helper(["updates"]), await app.member(), await app.admin()];
    const id = await posted(app, author, "A title");
    const offers = async (who: Person) => {
      const { html } = await app.as(who).get(PAGE);
      const article = html.slice(html.indexOf(`aria-labelledby="post-${id}"`)).split("</article>")[0]!;
      return { add: html.includes(`href="${PAGE}/new"`), edit: article.includes(`href="${PAGE}/${id}/edit"`), remove: article.includes('value="delete-post"') };
    };
    expect(await offers(ada)).toEqual({ add: false, edit: false, remove: false });
    expect(await offers(poster)).toEqual({ add: true, edit: false, remove: false });
    expect(await offers(author)).toEqual({ add: true, edit: true, remove: false });
    expect(await offers(boss)).toEqual({ add: true, edit: true, remove: true });
  }));
});

describe("commenting on an update", () => {
  test("a comment needs words or a picture, up to a limit, and only admins tag @everyone", () => inApp(async (app) => {
    const ada = await app.member();
    const id = await posted(app, await app.admin());
    const mine = await commented(app, ada, id, "Mine");
    const cases = [
      [{ body: "  " }, "Write a comment or add a picture first."],
      [{ body: "", imageKey: "../secret.png" }, "Upload the picture again."],
      [{ body: "z".repeat(2001), imageKey: picture() }, "Keep comments to 2000 characters."],
      [{ body: "Hi @everyone" }, "Only admins can tag @everyone. Remove it, or mention people by name."],
    ] as const;
    for (const [fields, problem] of cases) {
      expect((await send(app, ada, "comment", { id, ...fields })).actionData).toEqual({ ok: false, intent: "comment", problem });
      expect((await send(app, ada, "edit-comment", { id: mine, ...fields })).actionData).toEqual({ ok: false, intent: "edit-comment", problem });
    }
    const imageKey = picture();
    expect((await send(app, ada, "comment", { id, body: "", imageKey })).actionData).toEqual({ ok: true, intent: "comment" });
    expect((await shown(app, ada, id)).comments.map((c: { body: string; imageKey: string | null }) => [c.body, c.imageKey])).toEqual(
      expect.arrayContaining([["Mine", null], ["", imageKey]]),
    );
  }));

  test("a comment on a post that's gone, or a reply to another post's comment, isn't found", () => inApp(async (app) => {
    const [ada, boss] = [await app.member(), await app.admin()];
    const [id, other] = [await posted(app, boss), await posted(app, boss)];
    const elsewhere = await commented(app, ada, other, "Elsewhere");
    expect((await send(app, ada, "comment", { id: crypto.randomUUID(), body: "Hello" })).status).toBe(404);
    expect((await send(app, ada, "comment", { id, parentId: elsewhere, body: "Hello" })).status).toBe(404);
    expect((await shown(app, ada, id)).comments).toEqual([]);
  }));

  test("nobody edits another's comment; members delete their own, and admins anyone's", () => inApp(async (app) => {
    const [ada, eve, poster, boss] = [await app.member(), await app.member(), await app.helper(["updates"]), await app.admin()];
    const id = await posted(app, poster);
    const comment = await commented(app, ada, id, "Ada's words");
    const second = await commented(app, ada, id, "More words");
    for (const who of [eve, poster, boss]) expect((await send(app, who, "edit-comment", { id: comment, body: "Changed" })).status).toBe(404);
    for (const who of [eve, poster]) await send(app, who, "delete-comment", { id: comment });
    expect((await shown(app, eve, id)).comments).toHaveLength(2);
    await send(app, boss, "delete-comment", { id: comment });
    await send(app, ada, "delete-comment", { id: second });
    expect((await shown(app, eve, id)).comments).toEqual([]);
  }));

  test("posters see what an edited comment said before, until one marks it seen; members never do", () => inApp(async (app) => {
    const [ada, poster] = [await app.member({ first: "Ada" }), await app.helper(["updates"])];
    const id = await posted(app, poster, "News");
    const comment = await commented(app, ada, id, "I hate it");
    await send(app, ada, "edit-comment", { id: comment, body: "I love it" });
    const edits = async (who: Person) => (await app.as(who).get(PAGE)).data(ROUTE).edits.filter((e: { commentId: string }) => e.commentId === comment);
    expect(await edits(ada)).toEqual([]);
    const [edit] = await edits(poster);
    expect(edit).toMatchObject({ previousBody: "I hate it", newBody: "I love it", authorName: "Ada Example", postTitle: "News" });

    expect((await send(app, ada, "review-edits", { editId: String(edit.id) })).status).toBe(403);
    expect(await edits(poster)).toHaveLength(1);
    expect((await send(app, poster, "review-edits", { editId: [String(edit.id), "nonsense"] })).actionData).toEqual({ ok: true, intent: "review-edits" });
    expect(await edits(poster)).toEqual([]);
  }));
});

test("reactions take one emoji, and an unknown action or a missing post is refused", () => inApp(async (app) => {
  const ada = await app.member();
  const id = await posted(app, await app.admin());
  expect((await send(app, ada, "react", { id, target: "update-post", emoji: "👏" })).actionData).toEqual({ ok: true, intent: "react" });
  expect((await shown(app, ada, id)).reactions).toEqual({ counts: [{ emoji: "👏", count: 1 }], mine: "👏" });
  expect((await send(app, ada, "react", { id, target: "update-post", emoji: "yes" })).status).toBe(400);
  expect((await send(app, ada, "pin", { id })).status).toBe(400);
  expect((await send(app, ada, "react", { target: "update-post", emoji: "👏" })).status).toBe(404);
}));

test("the menu counts updates a member hasn't seen, until they open the page", () => inApp(async (app) => {
  const ada = await app.member();
  await app.as(ada).get(PAGE);
  const id = await posted(app, await app.admin());
  // Later than the visit, which happens at the same moment inside a test's transaction.
  await app.db`update public.update_posts set created_at = now() + interval '1 second' where id = ${id}`;
  const unseen = async (path: string) => (await app.as(ada).get(path)).data("routes/members/layout").unseenUpdates;
  expect(await unseen("/members/settings")).toBe(1);
  expect(await unseen(PAGE)).toBe(0);
}));

describe("templates for updates", () => {
  const TEMPLATES = `${PAGE}/templates`;
  const save = (app: TestApp, who: Person, fields: Record<string, string>) => app.as(who).post(TEMPLATES, { title: "Title", body: written("Words"), ...fields });

  test("a poster saves one and a new post starts from it, with who may change it", () => inApp(async (app) => {
    const [maker, poster, boss] = [await app.helper(["updates"]), await app.helper(["updates"]), await app.admin()];
    const name = `Weekly ${crypto.randomUUID()}`;
    const { id } = (await save(app, maker, { intent: "save", name })).json();
    const canUpdate = async (who: Person) => {
      const { templates } = (await app.as(who).get(`${PAGE}/new`)).data("routes/members/updates-new");
      return templates.find((t: { id: string }) => t.id === id).canUpdate;
    };
    expect([await canUpdate(maker), await canUpdate(poster), await canUpdate(boss)]).toEqual([true, false, true]);

    const title = crypto.randomUUID();
    await app.as(poster).post(`${PAGE}/new`, { title, body: written("Words"), template: id });
    expect(await app.db`select template from public.update_posts where title = ${title}`).toEqual([{ template: id }]);
  }));

  test("one needs a name nobody has used and some words, and a known action", () => inApp(async (app) => {
    const poster = await app.helper(["updates"]);
    const name = `Weekly ${crypto.randomUUID()}`;
    expect((await save(app, poster, { intent: "save", name })).json()).toMatchObject({ ok: true, intent: "save" });
    const refused = [
      [{ name: name.toUpperCase() }, `There's already a template called “${name.toUpperCase()}”. Choose another title.`],
      [{ name: " " }, "Give the template a title."],
      [{ name: "n".repeat(81) }, "Keep the template's title to 80 characters."],
      [{ name: "New", body: "" }, "Write something in the post first."],
      [{ name: "New", title: "t".repeat(201) }, "Keep the post's title to 200 characters."],
    ] as const;
    for (const [fields, problem] of refused) expect((await save(app, poster, { intent: "save", ...fields })).json()).toEqual({ ok: false, problem });
    expect((await save(app, poster, { intent: "rename", name })).status).toBe(400);
  }));

  test("posters update only their own and delete none, and admins do either to anyone's", () => inApp(async (app) => {
    const [maker, poster, ada, boss] = [await app.helper(["updates"]), await app.helper(["updates"]), await app.member(), await app.admin()];
    const { id } = (await save(app, maker, { intent: "save", name: crypto.randomUUID() })).json();
    const title = async () => (await app.db`select title from public.update_templates where id = ${id}`)[0]?.title;

    expect((await save(app, ada, { intent: "update", id, title: "By a member" })).status).toBe(403);
    expect((await save(app, poster, { intent: "update", id, title: "By another" })).json()).toMatchObject({ ok: false, problem: expect.stringContaining("You can only update templates you made") });
    expect(await title()).toBe("Title");
    expect((await save(app, maker, { intent: "update", id, title: "By its maker" })).json()).toEqual({ ok: true, intent: "update", id });
    expect((await save(app, boss, { intent: "update", id, title: "" })).json()).toEqual({ ok: true, intent: "update", id });
    expect(await title()).toBe("");

    expect((await save(app, maker, { intent: "delete", id })).status).toBe(403);
    expect((await save(app, boss, { intent: "delete", id })).json()).toEqual({ ok: true, intent: "delete", id: "" });
    const gone = "That template isn't there any more. Reload the page to see the current ones.";
    for (const intent of ["delete", "update"]) expect((await save(app, boss, { intent, id })).json()).toEqual({ ok: false, problem: gone });
  }));
});
