import { afterEach, describe, expect, test, vi } from "vitest";

import { plainToRichText } from "../../lib/rich-text";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const compose = "/admin/inbox/compose";
/** A message as the editor posts it. */
const words = (text: string) => JSON.stringify(plainToRichText(text));

/** Turns sending on, with Postmark refusing `refuse` in a batch, or answering `status` to everything. */
function postmark(app: TestApp, { status = 200, refuse = [] as string[] } = {}) {
  app.env.POSTMARK_SERVER_TOKEN = "test";
  const sent: { To: string; Subject: string }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { To: string; Subject: string } | { To: string; Subject: string }[];
    sent.push(...[body].flat());
    return Response.json(Array.isArray(body) ? body.map((m) => ({ ErrorCode: refuse.includes(m.To) ? 406 : 0, Message: "" })) : { MessageID: "m" }, { status });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

/** A group of plain addresses, under a name no other has. */
async function group(app: TestApp, emails: string[]) {
  const name = `Crew ${crypto.randomUUID().slice(0, 8)}`;
  const [row] = await app.db<{ id: string }[]>`insert into public.inbox_groups (name) values (${name}) returning id`;
  for (const email of emails) await app.db`insert into public.inbox_group_people (group_id, email) values (${row!.id}, ${email})`;
  return { id: row!.id, name, path: `/admin/inbox/settings/groups/${row!.id}` };
}

const drafts = (app: TestApp, who: Person) => app.db`select id, to_email, subject, topic, body from public.inbox_drafts where profile_id = ${who.id}`;
const threads = (app: TestApp, who: Person) => app.db`select id, topic, subject, correspondent_email, group_id, replied_by from public.inbox_threads where assigned_to = ${who.id}`;

describe("composing", () => {
  test("Admin is offered to admins only; anyone else filing there is refused rather than filed where others can read it", () => inApp(async (app) => {
    const [admin, helper] = [await app.admin(), await app.helper(["inbox"])];
    const sent = postmark(app);
    const topics = async (who: Person) => (await app.as(who).get(compose)).data("routes/admin/inbox-compose").topics.map((t: { value: string }) => t.value);
    expect(await topics(admin)).toContain("admin");
    expect(await topics(helper)).not.toContain("admin");

    const fields = { to: "bank@example.org", subject: "Budget", topic: "admin", body: words("Numbers") };
    for (const intent of ["send", "draft"]) {
      const refused = await app.as(helper).post(compose, { intent, ...fields });
      expect(refused.status).toBe(400);
      expect(refused.actionData.errors.topic).toContain("Only admins");
    }
    expect([sent, await threads(app, helper), await drafts(app, helper)].map((x) => x.length)).toEqual([0, 0, 0]);

    await app.as(admin).post(compose, { intent: "send", ...fields });
    expect(await threads(app, admin)).toEqual([expect.objectContaining({ topic: "admin", subject: "Budget", correspondent_email: "bank@example.org" })]);
  }));

  test("sending files it as the writer's own, answered, and throws away its draft", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const sent = postmark(app);
    const saved = await app.as(helper).post(compose, { intent: "draft", to: "", subject: "Hel", topic: "tech", body: words("Dear") });
    const [draft] = await drafts(app, helper);
    expect(saved.location).toBe(`${compose}?draft=${draft!.id}`);
    expect((await app.as(helper).get(saved.location!)).data("routes/admin/inbox-compose").start).toMatchObject({ subject: "Hel", topic: "tech", bodyRich: plainToRichText("Dear") });

    const done = await app.as(helper).post(compose, { intent: "send", draftId: draft!.id, to: "Bo@Example.org", subject: "Hello", topic: "tech", body: words("Dear Bo") });
    const [thread] = await threads(app, helper);
    expect(done.location).toBe(`/admin/inbox/${thread!.id}?done=sent`);
    expect(thread).toMatchObject({ topic: "tech", correspondent_email: "bo@example.org", replied_by: helper.id });
    expect(sent.map((m) => [m.To, m.Subject])).toEqual([["bo@example.org", "Hello"]]);
    expect(await drafts(app, helper)).toHaveLength(0);
  }));

  test("an email that can't go keeps what was written and leaves nothing in the inbox", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const send = (fields = {}) => app.as(helper).post(compose, { intent: "send", to: "bo@example.org", subject: "Hello", topic: "other", body: words("Hi"), ...fields });
    const unset = await send();
    expect(unset.status).toBe(503);
    expect(unset.actionData).toMatchObject({ input: { subject: "Hello", body: "Hi" }, errors: { send: expect.stringContaining("isn't set up yet") } });

    postmark(app);
    const empty = await send({ to: "", subject: " ", body: "" });
    expect(Object.keys(empty.actionData.errors).sort()).toEqual(["body", "subject", "to"]);
    expect((await send({ to: "nobody" })).actionData.errors.to).toContain("Enter an email address");

    postmark(app, { status: 500 });
    expect(app.logged).toEqual([]);
    const failed = await send();
    expect(failed.status).toBe(502);
    expect(failed.actionData.errors.send).toContain("didn't send");
  }));

  test("one person's draft can't be opened, overwritten or thrown away by another", () => inApp(async (app) => {
    const [writer, other] = [await app.helper(["inbox"]), await app.helper(["inbox"])];
    await app.as(writer).post(compose, { intent: "draft", to: "", subject: "Secret plan", topic: "other", body: "" });
    const [draft] = await drafts(app, writer);
    const peek = await app.as(other).get(`${compose}?draft=${draft!.id}`);
    expect(peek.data("routes/admin/inbox-compose").draftId).toBeNull();
    expect(peek.html).not.toContain("Secret plan");

    await app.as(other).post(compose, { intent: "discard", draftId: draft!.id });
    await app.as(other).post(compose, { intent: "draft", draftId: draft!.id, to: "", subject: "Changed", topic: "other", body: "" });
    expect((await drafts(app, writer)).map((d) => d.subject)).toEqual(["Secret plan"]);
    expect((await drafts(app, other)).map((d) => d.subject)).toEqual(["Changed"]);

    expect((await app.as(writer).post(compose, { intent: "discard", draftId: draft!.id })).location).toBe("/admin/inbox?folder=drafts");
    expect(await drafts(app, writer)).toHaveLength(0);
    expect((await app.as(writer).post(compose, { intent: "burn" })).status).toBe(400);
  }));

  test("a group's name sends to each person in it, says when some were refused, and needs someone in it", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const sent = postmark(app, { refuse: ["ben@example.org"] });
    const crew = await group(app, ["ann@example.org", "ben@example.org"]);
    const send = (to: string) => app.as(helper).post(compose, { intent: "send", to, subject: "Hi", topic: "other", body: words("All") });
    expect(app.logged).toEqual([]);
    const done = await send(crew.name.toUpperCase());
    const [thread] = await threads(app, helper);
    expect(done.location).toBe(`/admin/inbox/${thread!.id}?done=partly`);
    expect(thread).toMatchObject({ group_id: crew.id });
    expect(sent.map((m) => m.To).sort()).toEqual(["ann@example.org", "ben@example.org"]);

    const nobody = await send((await group(app, [])).name);
    expect(nobody.actionData.errors.to).toContain("Nobody is in that group yet");
    expect(await threads(app, helper)).toHaveLength(1);
  }));

  test("starts with the writer's signature", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    await app.db`insert into public.inbox_signatures (profile_id, body) values (${helper.id}, 'Helper, Limicon')`;
    expect(JSON.stringify((await app.as(helper).get(compose)).data("routes/admin/inbox-compose").start.bodyRich)).toContain("Helper, Limicon");
  }));
});

test("the To box suggests groups first, then people; Schedule's guests ask for people only", () => inApp(async (app) => {
  const helper = await app.helper(["inbox"]);
  const crew = await group(app, ["ann@example.org"]);
  const tag = crew.name.split(" ")[1]!;
  await app.member({ first: "Crew", last: tag });
  const suggested = async (query: string) => (await app.as(helper).get(`/admin/inbox/recipients?${query}`)).json().recipients.map((r: { source: string }) => r.source);
  expect(await suggested(`q=${encodeURIComponent(crew.name)}`)).toEqual(["group", "member"]);
  expect(await suggested(`q=${encodeURIComponent(crew.name)}&groups=0`)).toEqual(["member"]);
  expect(await suggested("q=%20")).toEqual([]);
}));

describe("groups", () => {
  test("only admins make or change them; others with the inbox can see who's in one", () => inApp(async (app) => {
    const helper = await app.helper(["inbox"]);
    const crew = await group(app, ["ann@example.org"]);
    expect((await app.as(helper).get(crew.path)).text).toContain("ann@example.org");
    expect((await app.as(helper).post("/admin/inbox/settings/groups", { name: "Mine" })).status).toBe(403);
    for (const [intent, fields] of [["add", { email: "spy@example.org" }], ["remove", { person: "ann@example.org" }], ["rename", { name: "Mine" }], ["delete", {}]] as const) {
      expect([intent, (await app.as(helper).post(crew.path, { intent, ...fields })).status]).toEqual([intent, 403]);
    }
    const after = await app.as(helper).get(crew.path);
    expect(after.data("routes/admin/inbox-group")).toMatchObject({ group: { name: crew.name, people: 1 } });
  }));

  test("an admin makes one, fills it, renames it and deletes it", () => inApp(async (app) => {
    const admin = app.as(await app.admin());
    const name = `Hosts ${crypto.randomUUID().slice(0, 8)}`;
    const made = await admin.post("/admin/inbox/settings/groups", { name });
    const path = made.location!.replace("?done=created", "");
    expect((await admin.post("/admin/inbox/settings/groups", { name: name.toUpperCase() })).actionData.error).toBe("There's already a group with that name.");
    expect((await admin.post("/admin/inbox/settings/groups", { name: " " })).status).toBe(400);

    const [ada, gone] = [await app.member({ first: "Ada" }), await app.member()];
    await app.db`update public.profiles set deactivated_at = now() where id = ${gone.id}`;
    const add = (email: string) => admin.post(path, { intent: "add", email });
    expect((await add(ada.email.toUpperCase())).location).toBe(`${path}?done=added`);
    expect((await add(ada.email)).actionData.addError).toBe("They're already in this group.");
    expect((await add(gone.email)).actionData.addError).toContain("deactivated");
    expect((await add("nope")).actionData).toMatchObject({ addError: expect.stringContaining("Enter an email address"), email: "nope" });
    expect((await admin.get(path)).data("routes/admin/inbox-group").people).toEqual([{ key: ada.id, name: "Ada Example", email: ada.email }]);

    const other = await group(app, []);
    expect((await admin.post(path, { intent: "rename", name: other.name })).actionData.nameError).toBe("There's already a group with that name.");
    expect((await admin.post(path, { intent: "rename", name: `${name} too` })).location).toBe(`${path}?done=renamed`);
    await admin.post(path, { intent: "remove", person: ada.id });
    expect((await admin.get(path)).data("routes/admin/inbox-group")).toMatchObject({ people: [], group: { name: `${name} too` } });
    expect((await admin.post(path, { intent: "burn" })).status).toBe(400);
    await admin.post(path, { intent: "delete" });
    expect((await admin.get(path)).status).toBe(404);
    expect((await admin.post(path, { intent: "add", email: ada.email })).status).toBe(404);
  }));

  test("a team's group follows the team, so its people can't be changed here nor the group deleted", () => inApp(async (app) => {
    const admin = await app.admin({ teams: ["organizing"] });
    const [team] = await app.db<{ id: string }[]>`select id from public.inbox_groups where team = 'organizing'`;
    const path = `/admin/inbox/settings/groups/${team!.id}`;
    const people = async () => (await app.as(admin).get(path)).data("routes/admin/inbox-group").people.map((p: { key: string }) => p.key);
    expect(await people()).toContain(admin.id);
    for (const fields of [{ intent: "add", email: "x@example.org" }, { intent: "remove", person: admin.id }, { intent: "delete" }]) {
      expect((await app.as(admin).post(path, fields)).status).toBe(409);
    }
    expect(await people()).toContain(admin.id);
  }));
});

test("Inbox settings saves who watches each subject, ignoring people without the inbox and subjects that can't be watched", () => inApp(async (app) => {
  const [helper, second, member] = [await app.helper(["inbox"]), await app.helper(["inbox"]), await app.member()];
  const watch = [`tech:${helper.id}`, `tickets:${helper.id}`, `tickets:${second.id}`, `tech:${member.id}`, `admin:${helper.id}`, "junk"];
  const saved = await app.as(helper).post("/admin/inbox/settings", { intent: "watchers", watch });
  expect(saved.actionData).toEqual({ saved: "watchers" });
  const { watchers } = (await app.as(helper).get("/admin/inbox/settings")).data("routes/admin/inbox-settings");
  expect(Object.keys(watchers).sort()).toEqual(["tech", "tickets"]);
  expect(watchers.tech).toEqual([helper.id]);
  expect([...watchers.tickets].sort()).toEqual([helper.id, second.id].sort());
  expect((await app.as(helper).post("/admin/inbox/settings", { intent: "burn" })).status).toBe(400);
}));
