import { describe, expect, test } from "vitest";

import { NO_ADDITIONS, type FormAdditions } from "../../lib/form-builder";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const question = (id: string, label: string) => ({ id, kind: "short", label, help: "", required: true, options: [] });
/** What the form builder posts for a form with these questions. */
const asking = (...questions: ReturnType<typeof question>[]) => JSON.stringify({ ...NO_ADDITIONS, slots: { main: { questions, sections: [] } } });

/** A form made from scratch by `clerk`, asking one question, shown to members. */
async function makeForm(app: TestApp, clerk: Person) {
  const title = `Lifts ${crypto.randomUUID().slice(0, 8)}`;
  const { location } = await app.as(clerk).post("/admin/forms", { title, intro: "Who needs a lift?" });
  await app.as(clerk).post(location!, { title, intro: "Who needs a lift?", additions: asking(question("qlift1", "Where from?")), shown: true });
  return { title, path: location!, slug: location!.split("/").at(-1)! };
}

type Entry = { key: string; title: string; total: number | null; to: string };
const entries = async (app: TestApp, who: Person): Promise<Entry[]> => (await app.as(who).get("/admin/forms")).data("routes/admin/forms").entries;

describe("a form made from scratch", () => {
  test("starts from a title, then members answer its questions and admins read who said what", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member({ first: "Bo", last: "Rider" })];
    const { title, path, slug } = await makeForm(app, clerk);
    expect((await app.as(bo).get(`/members/forms/${slug}`)).text).toContain("Where from?");
    await app.as(bo).post(`/members/forms/${slug}`, { "added.qlift1": "Halifax" });
    expect((await app.as(clerk).get(`${path}/responses`)).text).toMatch(new RegExp(`Responses to ${title}.*Bo Rider.*Where from\\?.*Halifax`));
    expect(await entries(app, clerk)).toContainEqual(expect.objectContaining({ key: `custom:${slug}`, title, total: 1, to: `${path}/responses` }));
  }));

  test("can be deleted until someone has answered it", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    const [answered, unused] = [await makeForm(app, clerk), await makeForm(app, clerk)];
    await app.as(bo).post(`/members/forms/${answered.slug}`, { "added.qlift1": "Halifax" });
    const kept = await app.as(clerk).post(answered.path, { intent: "delete" });
    expect([kept.status, kept.actionData.errors.form]).toEqual([409, expect.stringContaining("have answered this form")]);
    expect((await app.as(clerk).post(unused.path, { intent: "delete" })).location).toBe(`/admin/forms?deleted=${encodeURIComponent(unused.title)}`);
    expect((await app.as(clerk).get(answered.path)).status).toBe(200);
    for (const path of [unused.path, `${unused.path}/preview`, `${unused.path}/responses`]) expect((await app.as(clerk).get(path)).status, path).toBe(404);
  }));

  test("hidden from members, it stays open to preview", () => inApp(async (app) => {
    const [clerk, bo] = [await app.helper(["settings"]), await app.member()];
    const { title, path, slug } = await makeForm(app, clerk);
    await app.as(clerk).post(path, { title, intro: "", additions: asking(question("qlift1", "Where from?")) });
    const closed = await app.as(bo).get(`/members/forms/${slug}`);
    expect(closed.text).not.toContain("Where from?");
    await app.as(bo).post(`/members/forms/${slug}`, { "added.qlift1": "Halifax" });
    expect((await app.as(clerk).get(`${path}/responses`)).data("routes/admin/custom-form-responses").responses).toEqual([]);
    expect((await app.as(clerk).get(`${path}/preview`)).text).toContain("Where from?");
  }));

  test("a missing title or question keeps what was there, and returns what was typed", () => inApp(async (app) => {
    const clerk = await app.helper(["settings"]);
    expect((await app.as(clerk).post("/admin/forms", { title: " ", intro: "" })).actionData.errors).toHaveProperty("title");
    const { path, title } = await makeForm(app, clerk);
    const refused = await app.as(clerk).post(path, { title: "", intro: "New text", additions: asking(question("qlift1", "")), shown: true });
    expect(refused.status).toBe(400);
    expect(refused.actionData).toMatchObject({ details: { title: "", intro: "New text" }, errors: { title: expect.any(String), "qlift1.label": "Write the question." } });
    expect((await app.as(clerk).get(path)).data("routes/admin/custom-form-edit").form).toMatchObject({ title, intro: "Who needs a lift?" });
  }));
});

describe("the members' built-in forms", () => {
  test("a blank text is refused beside its question, and nothing is saved", () => inApp(async (app) => {
    const clerk = await app.helper(["settings"]);
    const stored = () => app.db`select texts, additions, shown from public.member_forms where id = 'incident'`;
    const before = await stored();
    const refused = await app.as(clerk).post("/admin/forms/incident", { description: " ", additions: JSON.stringify(NO_ADDITIONS satisfies FormAdditions), shown: true });
    expect([refused.status, refused.actionData.errors, refused.actionData.input.description]).toEqual([400, { description: expect.any(String) }, ""]);
    expect(await stored()).toEqual(before);
  }));

  test("a form that doesn't exist is not found, to edit or preview", () => inApp(async (app) => {
    const clerk = await app.helper(["settings"]);
    for (const path of ["/admin/forms/made-up", "/admin/forms/made-up/preview", "/admin/forms/toString"]) expect((await app.as(clerk).get(path)).status, path).toBe(404);
    expect((await app.as(clerk).post("/admin/forms/made-up", {})).status).toBe(404);
  }));
});

describe("submissions", () => {
  /** An ended session whose host shared a recording by link and by file. */
  async function recorded(app: TestApp, privacy: string | null) {
    const host = await app.member({ first: "Hana", last: "Host" });
    const sessionId = await app.session({ host, title: "Quiet circle", startsAt: new Date(Date.now() - 48 * 3600_000) });
    if (privacy) await app.db`update public.sessions set privacy = ${privacy} where id = ${sessionId}`;
    const recording = { key: `content/${crypto.randomUUID()}.mp4`, name: "circle.mp4", size: 5000, role: "video" };
    await app.db`
      insert into public.session_content (session_id, profile_id, recording_link, recording_files)
      values (${sessionId}, ${host.id}, 'https://zoom.example/rec/secret', ${app.db.json([recording])})
    `;
    return recording;
  }

  test("a participants-only session's recording is named, but nothing on the page opens it", () => inApp(async (app) => {
    const admin = await app.admin();
    const { key } = await recorded(app, "participants");
    const page = await app.as(admin).get("/admin/forms/submissions/content");
    expect(page.text).toContain("Hana Host");
    expect(page.text).toContain("circle.mp4");
    expect(page.text).toContain("its recordings play only for the people who came");
    for (const secret of ["zoom.example", key]) expect(page.html, secret).not.toContain(secret);
  }));

  test("any other session's recording opens from its link and file", () => inApp(async (app) => {
    const admin = await app.admin();
    const { key } = await recorded(app, null);
    const page = await app.as(admin).get("/admin/forms/submissions/content");
    expect(page.html).toContain('href="https://zoom.example/rec/secret"');
    expect(page.html).toContain(`href="/members/content/files/${key.replace("content/", "")}"`);
  }));

  test("a role that edits forms sees its own forms' counts, but not the ones about people", () => inApp(async (app) => {
    const [admin, clerk] = [await app.admin(), await app.helper(["settings"])];
    await recorded(app, null);
    const totals = async (who: Person) => Object.fromEntries((await entries(app, who)).map((entry) => [entry.key, entry.total]));
    expect(await totals(admin)).toMatchObject({ "session-content": 1, "host-session": 1, "reported-posts": expect.any(Number), contact: expect.any(Number) });
    const own = await totals(clerk);
    expect(own).toMatchObject({ "session-content": null, "host-session": null, incident: null, contact: null, "co-creation": null, stitchfest: 0 });
    expect(own).not.toHaveProperty("reported-posts");
    const { forms } = (await app.as(clerk).get("/admin/forms")).data("routes/admin/layout");
    expect(forms.map((form: Entry) => form.key)).not.toContain("incident");
    expect((await app.as(admin).get("/admin/forms/submissions")).location).toBe("/admin/forms");
    expect((await app.as(clerk).get("/admin/forms/submissions/content")).status).toBe(403);
    expect((await app.as(admin).get("/admin/forms/submissions/made-up")).status).toBe(404);
  }));
});

describe("the forms that aren't members' pages", () => {
  test("every form is listed in alphabetical order, with the contact form and what used to be in the menu", () => inApp(async (app) => {
    const admin = await app.admin();
    const titles = (await entries(app, admin)).map((entry) => entry.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true })));
    expect(titles).toEqual(expect.arrayContaining(["Contact the Organizing Team", "Co-Creation Requests", "Incident Report", "Reported posts"]));
  }));

  test("letters from the contact form are counted, and rewording it changes the public website", () => inApp(async (app) => {
    const [admin, ada] = [await app.admin(), await app.member()];
    const total = async () => (await entries(app, admin)).find((entry) => entry.key === "contact")!;
    const before = await total();
    await app.db`insert into public.inbox_threads (topic, subject, correspondent_name, correspondent_email) values ('general', 'Contact Form: General Questions', 'Ada', 'ada@example.com')`;
    await app.db`insert into public.inbox_messages (thread_id, direction, from_name, from_email, to_email, body) select id, 'in', 'Ada', 'ada@example.com', 'team@limicon.org', 'Hello' from public.inbox_threads where correspondent_email = 'ada@example.com' and subject = 'Contact Form: General Questions'`;
    expect((await total()).total).toBe(before.total! + 1);

    await app.as(admin).post("/admin/forms/contact", { title: "Write to us", additions: JSON.stringify(NO_ADDITIONS) });
    expect((await app.as(ada).get("/faq")).text).toContain("Write to us");
    expect((await app.as(admin).get("/admin/forms/contact/preview")).location).toBe("/contact");
  }));

  test("Co-Creation Requests has an editor, a preview and a page to share", () => inApp(async (app) => {
    const [admin, ada] = [await app.admin(), await app.member()];
    await app.as(admin).post("/admin/forms/co-creation", { body: "What should we talk about?", additions: JSON.stringify(NO_ADDITIONS) });
    for (const [who, path] of [[admin, "/admin/forms/co-creation/preview"], [ada, "/members/co-creation"]] as const) {
      expect((await app.as(who).get(path)).text).toContain("What should we talk about?");
    }
  }));

  test("questions added to the contact form arrive at the end of the letter, and to Co-Creation Requests under the request", () => inApp(async (app) => {
    const [admin, ada] = [await app.admin(), await app.member()];
    const additions = (slot: string) => JSON.stringify({ ...NO_ADDITIONS, slots: { [slot]: { questions: [question("qmore1", "How did you hear of us?")], sections: [] } } });
    await app.as(admin).post("/admin/forms/contact", { additions: additions("letter") });
    await app.as(admin).post("/admin/forms/co-creation", { additions: additions("form") });

    const email = `${crypto.randomUUID()}@example.com`;
    const letter = { name: "Rae", email, subject: "general", message: "Hello there" };
    expect((await app.as(ada).post("/contact", letter)).json().errors).toHaveProperty(["added.qmore1"]);
    expect((await app.as(ada).post("/contact", { ...letter, "added.qmore1": "A friend" })).json()).toEqual({ sent: true });
    const [message] = await app.db<[{ body: string }]>`select m.body from public.inbox_messages m join public.inbox_threads t on t.id = m.thread_id where t.correspondent_email = ${email}`;
    expect(message.body).toMatch(/^Hello there\n\nHow did you hear of us\?\nA friend/);

    const send = async (fields: Record<string, string>) => (await app.as(ada).post("/members/co-creation", { body: "More dancing", ...fields })).actionData;
    expect(await send({})).toMatchObject({ ok: false, errors: { "added.qmore1": expect.any(String) } });
    expect(await send({ "added.qmore1": "The newsletter" })).toEqual({ ok: true });
    expect((await app.as(admin).get("/admin/co-creation")).text).toMatch(/More dancing.*How did you hear of us\?.*The newsletter/);
  }));
});
