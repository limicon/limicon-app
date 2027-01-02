import { describe, expect, test } from "vitest";

import { newSection } from "../../lib/site-pages";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const mark = () => crypto.randomUUID().slice(0, 8);
/** A document as the rich text editor posts it. */
const doc = (...lines: string[]) => JSON.stringify({ type: "doc", content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) });

describe("the FAQ", () => {
  test("a draft shows only in the console until it's published, and a deleted answer goes from the site", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const question = `May I bring a dog? ${mark()}`;
    const post = (fields: Record<string, string | boolean>) => app.as(editor).post("/admin/faq", fields);
    const onSite = async () => (await app.visitor.get("/faq")).text.includes(question);
    await post({ intent: "add", question, answer: "If it's quiet.", category: "sessions" });
    const entry = (await app.as(editor).get("/admin/faq")).data("routes/admin/faq").entries.find((e: { question: string }) => e.question === question);
    expect([entry.published, await onSite()]).toEqual([false, false]);

    const entryId = String(entry.id);
    expect((await post({ intent: "save", entryId, question, answer: "Yes.", category: "sessions", published: true })).location).toBe(`/admin/faq?done=saved#entry-${entry.id}`);
    expect(await onSite()).toBe(true);
    await post({ intent: "delete", entryId });
    expect(await onSite()).toBe(false);
  }));

  test("rearranging saves the order and each question's headline", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const run = mark();
    for (const q of ["one", "two"]) await app.as(editor).post("/admin/faq", { intent: "add", question: `${q} ${run}`, answer: "Yes", category: "about" });
    const entries = async (): Promise<{ id: number; question: string; category: string }[]> =>
      (await app.as(editor).get("/admin/faq?rearrange=1")).data("routes/admin/faq").entries;
    const mine = async () => (await entries()).filter((e) => e.question.endsWith(run)).map((e) => [e.question.split(" ")[0], e.category]);
    const before = await entries();
    const arranged = [before.at(-1)!, ...before.slice(0, -1)].map((e, i) => `${i === 0 ? "data" : e.category}:${e.id}`);
    expect((await app.as(editor).post("/admin/faq", { intent: "arrange", place: arranged })).location).toBe("/admin/faq?done=arranged");
    expect(await mine()).toEqual([["two", "data"], ["one", "about"]]);
    expect((await app.as(editor).post("/admin/faq", { intent: "arrange", place: ["elsewhere:1"] })).status).toBe(400);
  }));

  test("a blank question or answer is refused on its own entry, and an unknown intent outright", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const refused = await app.as(editor).post("/admin/faq", { intent: "save", entryId: "7", question: "", answer: "Yes", category: "about" });
    expect([refused.status, refused.actionData]).toEqual([400, { entryId: 7, input: { question: "", answer: "Yes", category: "about", published: false }, errors: { question: "Write the question." } }]);
    expect((await app.as(editor).post("/admin/faq", { intent: "wipe" })).status).toBe(400);
  }));
});

describe("policies", () => {
  test("an added one is public at an address of its own, without scripts or a typed-in date", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const title = `Photo policy ${mark()}`;
    const body = JSON.stringify({ type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Ask first.", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
      { type: "paragraph", content: [{ type: "text", text: "Last updated in 1999" }] },
    ] });
    const add = () => app.as(editor).post("/admin/policies", { title, body });
    const slug = new URLSearchParams((await add()).location!.split("?")[1]).get("saved")!;
    const page = await app.visitor.get(`/policies/${slug}`);
    expect(page.text).toContain("Ask first.");
    expect(page.html).not.toContain("javascript:alert");
    expect(page.text).not.toContain("1999");
    // A second policy with the same title doesn't replace the first.
    expect((await add()).location).toBe(`/admin/policies?saved=${slug}-2`);

    await app.as(editor).post(`/admin/policies/${slug}`, { body: doc("Ask twice.") });
    expect((await app.visitor.get(`/policies/${slug}`)).text).toContain("Ask twice.");
  }));

  test("the host guidelines are edited here, and members read the new text before hosting", () => inApp(async (app) => {
    const [editor, member] = [await app.helper(["website"]), await app.member()];
    await app.db`update public.editions set host_form_open = true where id = ${(await app.edition()).id}`;
    await app.db`update public.site_documents set body = null where slug = 'host-guidelines'`;
    const pages = ["/members/host", "/members/host/guidelines"];
    for (const path of pages) expect((await app.as(member).get(path)).text).toContain("Tips for session hosts");

    expect((await app.as(editor).get("/admin/policies")).text).toContain("Host Guidelines");
    await app.as(editor).post("/admin/policies/host-guidelines", { body: doc("Bring snacks.") });
    for (const path of pages) {
      const { text } = await app.as(member).get(path);
      expect(text).toContain("Bring snacks.");
      expect(text).not.toContain("Tips for session hosts");
    }
    // Members only: the public site neither lists nor shows them.
    expect((await app.visitor.get("/policies/host-guidelines")).location).toBe("/members/host/guidelines");
    expect((await app.visitor.get("/privacy")).text).not.toContain("Host Guidelines");
  }));

  test("one without a title or text isn't added, and one can't be emptied", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const add = async (title: string, body: string) => {
      const page = await app.as(editor).post("/admin/policies", { title, body });
      return [page.status, Object.keys(page.actionData.errors)];
    };
    expect(await add(" ", "")).toEqual([400, ["title", "body"]]);
    expect(await add("x".repeat(500), doc("Text"))).toEqual([400, ["title"]]);
    expect(await add("Empty", JSON.stringify({ type: "doc", content: [] }))).toEqual([400, ["body"]]);

    const { location } = await app.as(editor).post("/admin/policies", { title: `Kept ${mark()}`, body: doc("Kept text") });
    const slug = location!.split("saved=")[1]!;
    expect((await app.as(editor).post(`/admin/policies/${slug}`, { body: "not a document" })).status).toBe(400);
    expect((await app.visitor.get(`/policies/${slug}`)).text).toContain("Kept text");
    expect((await app.as(editor).get(`/admin/policies/none-${mark()}`)).status).toBe(404);
  }));
});

describe("website pages", () => {
  const pagePost = (slug: string, meta: object = {}, sections: unknown[] = [newSection("text", "intro")]) =>
    JSON.stringify({ meta: { title: `About ${slug}`, slug, menuLabel: "", inMenu: true, published: true, ...meta }, sections });
  const create = (app: TestApp, editor: Person, slug: string, meta?: object) => app.as(editor).post("/admin/website/new", { page: pagePost(slug, meta) });
  const flag = (app: TestApp, editor: Person, intent: string, slug: string) => app.as(editor).post("/admin/website", { intent, slug });

  test("an unpublished page is for admins only, until it's published", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const slug = `about-${mark()}`;
    expect((await create(app, editor, slug, { published: false })).location).toBe(`/${slug}?edit=1`);
    expect([(await app.visitor.get(`/${slug}`)).status, (await app.as(await app.member()).get(`/${slug}`)).status, (await app.as(editor).get(`/${slug}`)).status]).toEqual([404, 404, 200]);
    await flag(app, editor, "publish", slug);
    expect((await app.visitor.get(`/${slug}`)).text).toContain(`About ${slug}`);
    await flag(app, editor, "hide", slug);
    // Out of the menu, it still opens at its address.
    const hidden = await app.visitor.get(`/${slug}`);
    expect([hidden.status, hidden.html.includes(`href="/${slug}"`)]).toEqual([200, false]);
    await flag(app, editor, "delete", slug);
    expect((await app.as(editor).get(`/${slug}`)).status).toBe(404);
  }));

  test("a new page can't take another's address or one the app uses", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const slug = `about-${mark()}`;
    await create(app, editor, slug);
    const taken = await create(app, editor, slug);
    expect([taken.status, taken.actionData.errors.slug]).toEqual([409, expect.stringContaining("already uses")]);
    for (const bad of ["admin", "Not a slug!"]) expect((await create(app, editor, bad)).actionData.errors, bad).toHaveProperty("slug");
  }));

  test("a draft stays out of the public page until it's published, and discarding it brings back what's there", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const slug = `about-${mark()}`;
    await create(app, editor, slug);
    const path = `/admin/website/${slug}`;
    const draft = pagePost(slug, { title: "Half-written" });
    expect((await app.as(editor).post(path, { intent: "save-draft", page: draft })).actionData.draftSavedAt).toEqual(expect.any(String));
    expect((await app.visitor.get(`/${slug}?edit=1`)).data("routes/public/page")).toMatchObject({ editing: false, draft: null, page: { title: `About ${slug}` } });
    expect((await app.as(editor).get(`/${slug}?edit=1`)).data("routes/public/page").draft.meta.title).toBe("Half-written");
    // Someone who can open the console without editing the website doesn't see it.
    expect((await app.as(await app.helper(["orders"])).get(`/${slug}?edit=1`)).data("routes/public/page")).toMatchObject({ editing: false, draft: null });

    await app.as(editor).post(path, { intent: "discard-draft" });
    expect((await app.as(editor).get(`/${slug}?edit=1`)).data("routes/public/page").draft).toBeNull();
    await app.as(editor).post(path, { intent: "save-draft", page: draft });
    await app.as(editor).post(path, { page: draft });
    expect((await app.as(editor).get(`/${slug}?edit=1`)).data("routes/public/page")).toMatchObject({ draft: null, page: { title: "Half-written" } });
  }));

  test("a draft with nowhere to go, or that can't be read, says it wasn't saved", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const save = (slug: string, page: string) => app.as(editor).post(`/admin/website/${slug}`, { intent: "save-draft", page });
    for (const [slug, page] of [["new", pagePost("anything")], ["home", "{"], [`gone-${mark()}`, pagePost("gone")]] as const) {
      expect((await save(slug, page)).actionData, slug).toEqual({ draftSavedAt: null });
    }
  }));

  test("saving a page someone else has deleted or moved says so, rather than losing the work", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const slug = `gone-${mark()}`;
    const saved = await app.as(editor).post(`/admin/website/${slug}`, { page: pagePost(slug) });
    expect(saved.actionData).toEqual({ errors: { sections: expect.stringContaining("nothing was saved") } });
  }));

  test("nobody without the website privilege can save a page, its draft or the theme from the public site", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const slug = `about-${mark()}`;
    await create(app, editor, slug);
    const stored = () => app.db`select p.*, (select count(*) from public.site_page_drafts where page_id = p.id) as drafts from public.site_pages p where slug = ${slug}`;
    const before = await stored();
    const page = pagePost(slug, { title: "Defaced" });
    const [member, clerk] = [await app.member(), await app.helper(["orders", "settings"])];
    for (const who of [null, member, clerk]) {
      for (const fields of [{ page }, { page, intent: "save-draft" }, { theme: "{}", intent: "save-theme" }]) {
        expect((await app.as(who).post(`/${slug}`, fields)).status, `${who?.name} ${JSON.stringify(fields)}`).toBe(404);
      }
    }
    expect(await stored()).toEqual(before);
    expect(await app.db`select 1 from public.site_theme where updated_by in (${member.id}, ${clerk.id})`).toEqual([]);
  }));

  test("the front page can't be unpublished or deleted, and an unknown intent is refused", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    for (const intent of ["unpublish", "delete"]) await flag(app, editor, intent, "home");
    expect(await app.db`select published from public.site_pages where slug = 'home'`).toEqual([{ published: true }]);
    expect((await flag(app, editor, "rename", "home")).status).toBe(400);
  }));
});
