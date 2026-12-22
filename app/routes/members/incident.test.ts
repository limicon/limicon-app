import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

/** The fewest answers a report can have. */
const report = {
  contactBy: "email", occurredOn: "2026-03-20", place: "session", types: "intimidation", affected: "me", affectedRoles: "participant",
  othersRoles: "host", description: "They shouted at me.", resolutionAttempted: "no", resolved: "no", preferences: "talk_first",
};
const reportsBy = async (app: TestApp, who: Person) =>
  [...await app.db`select id, description, private, hidden_from, added_answers from public.incident_reports where reporter_id = ${who.id}`];
const notifiedOf = async (app: TestApp, who: Person) => (await app.db`select 1 from public.notifications where actor_id = ${who.id} and kind = 'incident'`).length;

describe("the Incident Report", () => {
  test("is saved for the admins, and its thank-you page repeats nothing from it", () => inApp(async (app) => {
    const [ada, admin] = [await app.member({ first: "Ada" }), await app.admin()];
    const sent = await app.as(ada).post("/members/incident", report);
    expect(sent.location).toBe("/members/incident?sent=1");
    const [saved] = await reportsBy(app, ada);
    expect(saved).toMatchObject({ description: "They shouted at me.", private: false, hidden_from: [] });
    expect((await app.db`select 1 from public.notifications where recipient_id = ${admin.id} and incident_id = ${saved!.id}`).length).toBe(1);
    const thanks = await app.as(ada).get(sent.location!);
    expect(thanks.text).toContain("Your report was sent.");
    expect(thanks.text).not.toContain("shouted");
  }));

  test("with an answer missing is refused by name, and nobody is told", () => inApp(async (app) => {
    const ada = await app.member();
    await app.admin();
    const page = await app.as(ada).post("/members/incident", { ...report, description: " ", place: null });
    expect(Object.keys(page.actionData.errors).sort()).toEqual(["description", "place"]);
    expect(page.text).toContain("Describe what happened");
    expect([await reportsBy(app, ada), await notifiedOf(app, ada)]).toEqual([[], 0]);
  }));

  test("hidden from an admin it tags, doesn't notify them, and is refused when it would be hidden from nobody", () => inApp(async (app) => {
    const [ada, named, other] = [await app.member(), await app.admin({ first: "Named" }), await app.admin({ first: "Other" })];
    const hiding = { ...report, private: "on", othersNames: `It was @${named.name}` };
    const nobody = await app.as(ada).post("/members/incident", hiding);
    expect(Object.keys(nobody.actionData.errors)).toEqual(["private"]);
    expect(await reportsBy(app, ada)).toEqual([]);

    expect((await app.as(ada).post("/members/incident", { ...hiding, othersNamesMention: named.id })).location).toBe("/members/incident?sent=1");
    const [saved] = await reportsBy(app, ada);
    expect(saved).toMatchObject({ private: true, hidden_from: [named.id] });
    const told = await app.db`select recipient_id from public.notifications where incident_id = ${saved!.id} and recipient_id in (${named.id}, ${other.id})`;
    expect(told.map((row) => row.recipient_id)).toEqual([other.id]);
  }));

  test("isn't sent when someone it should be hidden from changed their name meanwhile", () => inApp(async (app) => {
    const [ada, named] = [await app.member(), await app.admin({ first: "Named" })];
    await app.admin({ first: "Other" });
    const tagged = { ...report, othersNames: `It was @${named.name}`, othersNamesMention: named.id, witnesses: "@Other", private: "on" };
    await app.db`update public.profiles set first_name = 'Renamed' where id = ${named.id}`;
    const page = await app.as(ada).post("/members/incident", tagged);
    expect(Object.keys(page.actionData.errors)).toEqual(["othersNames"]);
    expect([await reportsBy(app, ada), await notifiedOf(app, ada)]).toEqual([[], 0]);
    // Tags hide nothing from anyone in a report that isn't private.
    expect((await app.as(ada).post("/members/incident", { ...tagged, private: null })).location).toBe("/members/incident?sent=1");
  }));

  test("names the admins only when the form has a Tag admins question, and hides the report from those tagged", () => inApp(async (app) => {
    const [ada, tagged] = [await app.member(), await app.admin({ first: "Tagged" })];
    const admins = async () => (await app.as(ada).get("/members/incident")).data("routes/members/incident").admins.map((admin: { id: string }) => admin.id);
    const additions = {
      hidden: [], slots: { people: { questions: [{ id: "tagging", kind: "admins", label: "Is an admin involved?", help: "", required: false, options: [] }], sections: [] } },
    };
    await app.db`
      insert into public.member_forms (id, additions) values ('incident', ${app.db.json({ hidden: [], slots: {} })})
      on conflict (id) do update set additions = excluded.additions, shown = true`;
    expect(await admins()).toEqual([]);
    await app.db`update public.member_forms set additions = ${app.db.json(additions)} where id = 'incident'`;
    expect(await admins()).toContain(tagged.id);

    // Someone who isn't an admin can't be tagged there.
    const refused = await app.as(ada).post("/members/incident", { ...report, "added.tagging": [tagged.id, ada.id] });
    expect(Object.keys(refused.actionData.errors)).toEqual(["added.tagging"]);
    expect(await reportsBy(app, ada)).toEqual([]);
    await app.as(ada).post("/members/incident", { ...report, "added.tagging": [tagged.id] });
    expect(await reportsBy(app, ada)).toMatchObject([{ private: false, hidden_from: [tagged.id], added_answers: [{ kind: "admins", value: [tagged.id] }] }]);
  }));

  test("can't be opened or sent while admins have it hidden", () => inApp(async (app) => {
    const ada = await app.member();
    await app.db`
      insert into public.member_forms (id, shown) values ('incident', false)
      on conflict (id) do update set shown = false`;
    expect((await app.as(ada).get("/members/incident")).location).toBe("/members?closed=incident");
    expect((await app.as(ada).post("/members/incident", report)).location).toBe("/members?closed=incident");
    expect(await reportsBy(app, ada)).toEqual([]);
  }));
});

describe("a form admins made", () => {
  /** A form with one required question and one that isn't. */
  async function form(app: TestApp, shown = true) {
    const slug = `t-${crypto.randomUUID().slice(0, 8)}`;
    const question = (id: string, label: string, required: boolean) => ({ id, kind: "short", label, help: "", required, options: [] });
    const additions = { hidden: [], slots: { main: { questions: [question("bring1", "What will you bring?", true), question("diet01", "Any allergies?", false)], sections: [] } } };
    await app.db`insert into public.custom_forms (slug, title, intro, additions, shown) values (${slug}, 'Potluck', 'Join us', ${app.db.json(additions)}, ${shown})`;
    const responses = () => app.db`select r.profile_id, r.answers from public.custom_form_responses r join public.custom_forms f on f.id = r.form_id where f.slug = ${slug}`;
    return { path: `/members/forms/${slug}`, slug, responses };
  }

  test("is sent with each question as it was asked", () => inApp(async (app) => {
    const ada = await app.member();
    const { path, responses } = await form(app);
    const sent = await app.as(ada).post(path, { "added.bring1": " Soup ", "added.other1": "Not asked" });
    expect(sent.location).toBe(`${path}?sent=1`);
    expect([...await responses()]).toEqual([{ profile_id: ada.id, answers: [{ id: "bring1", question: "What will you bring?", value: ["Soup"], answer: "Soup" }] }]);
    expect((await app.as(ada).get(sent.location!)).text).toContain("Your answers were sent.");
  }));

  test("missing a required answer isn't sent, and keeps what was typed", () => inApp(async (app) => {
    const ada = await app.member();
    const { path, responses } = await form(app);
    const page = await app.as(ada).post(path, { "added.diet01": "Walnuts & <nuts>" });
    expect(page.actionData.errors).toEqual({ "added.bring1": "Answer this question." });
    expect(page.html).toContain('value="Walnuts &amp; &lt;nuts&gt;"');
    expect([...await responses()]).toEqual([]);
  }));

  test("sends members Home while it's hidden, and isn't found once it's gone", () => inApp(async (app) => {
    const ada = await app.member();
    const { path, slug, responses } = await form(app, false);
    expect((await app.as(ada).get(path)).location).toBe(`/members?closed=${slug}`);
    expect((await app.as(ada).post(path, { "added.bring1": "Soup" })).location).toBe(`/members?closed=${slug}`);
    expect([...await responses()]).toEqual([]);
    expect((await app.as(ada).get("/members/forms/no-such-form")).status).toBe(404);
  }));
});
