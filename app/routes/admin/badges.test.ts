import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const DEFAULTS = ["urgent", "tasks", "emails", "insights", "incidents", "co_creation", "stitchfest", "reports"];

const save = (app: TestApp, who: Person, badge: string[]) => {
  const form = new FormData();
  form.set("intent", "badges");
  for (const key of badge) form.append("badge", key);
  return app.as(who).post("/admin/settings", form);
};
/** The menu's numbers on a page. Policies counts nothing itself. */
const numbers = async (app: TestApp, who: Person, path = "/admin/policies") => (await app.as(who).get(path)).data("routes/admin/layout").toAddress as Record<string, number>;
const offered = async (app: TestApp, who: Person) =>
  Object.fromEntries((await app.as(who).get("/admin/settings")).data("routes/admin/settings").badges.map((b: { key: string; shown: boolean }) => [b.key, b.shown])) as Record<string, boolean>;
/** Each form's own number, under Forms in the menu. */
const formNumbers = async (app: TestApp, who: Person) => {
  const { forms } = (await app.as(who).get("/admin/policies")).data("routes/admin/layout");
  return Object.fromEntries(forms.map((form: { key: string; count: number }) => [form.key, form.count])) as Record<string, number>;
};
/** The transaction's clock stands still, so what a badge has seen is moved back instead. */
const earlier = (app: TestApp, who: Person) => app.db`update public.admin_badge_seen set seen_at = seen_at - interval '1 hour' where profile_id = ${who.id}`;

const suggest = async (app: TestApp, who: Person) =>
  app.db`insert into public.co_creation_submissions (edition_id, profile_id, body) values (${(await app.edition()).id}, ${who.id}, 'More breaks')`;

describe("badges in Settings", () => {
  test("lists the ones the person's roles cover, with the defaults ticked", () => inApp(async (app) => {
    expect(await offered(app, await app.admin())).toEqual({ ...Object.fromEntries(DEFAULTS.map((key) => [key, true])), feedback: false, content: false, sessions: false, users: false });
    expect(await offered(app, await app.admin({ teams: ["organizing"] }))).toMatchObject({ discussions: true });
    expect(await offered(app, await app.helper(["orders"]))).toEqual({ tasks: true, users: false });
  }));

  test("turning one off hides its number for that person alone, and it comes back with what's waiting", () => inApp(async (app) => {
    const [ada, bo, member] = [await app.admin(), await app.admin(), await app.member()];
    await suggest(app, member);
    expect((await formNumbers(app, ada))["co-creation"]).toBe(1);

    expect((await save(app, ada, DEFAULTS.filter((key) => key !== "co_creation"))).actionData).toEqual({ saved: "badges" });
    expect(await offered(app, ada)).toMatchObject({ co_creation: false, tasks: true });
    expect((await formNumbers(app, ada))["co-creation"]).toBe(0);
    expect((await formNumbers(app, bo))["co-creation"]).toBe(1);

    await save(app, ada, DEFAULTS);
    expect((await formNumbers(app, ada))["co-creation"]).toBe(1);
  }));

  test("a badge the person's roles don't cover can't be turned on", () => inApp(async (app) => {
    const helper = await app.helper(["website"]);
    await save(app, helper, ["tasks", "reports", "made_up"]);
    expect(await app.db`select badge, shown from public.admin_badge_choices where profile_id = ${helper.id}`).toEqual([{ badge: "tasks", shown: true }]);
  }));
});

describe("the Urgent badge", () => {
  test("stays on whatever is posted", () => inApp(async (app) => {
    const admin = await app.admin();
    await save(app, admin, ["tasks"]);
    expect(await offered(app, admin)).toMatchObject({ urgent: true, tasks: true, reports: false });
    expect(await app.db`select 1 from public.admin_badge_choices where profile_id = ${admin.id} and badge = 'urgent'`).toHaveLength(0);
    await suggest(app, await app.member());
    expect((await numbers(app, admin))["/admin/tasks#urgent"]).toBeGreaterThan(0);
  }));
});

describe("badges that count what's new", () => {
  test("Users counts accounts made since it was turned on, until the page is opened", () => inApp(async (app) => {
    const admin = await app.admin();
    await save(app, admin, ["users"]);
    // Other tests make accounts meanwhile, so what counts here is far enough ahead to leave them out.
    await app.db`update public.admin_badge_seen set seen_at = now() + interval '1 hour' where profile_id = ${admin.id}`;
    const newcomer = await app.person();
    await app.db`update public.profiles set created_at = now() + interval '2 hours' where id = ${newcomer.id}`;
    expect((await numbers(app, admin))["/admin/users"]).toBe(1);
    // Someone's own page isn't the list.
    expect((await numbers(app, admin, `/admin/users/${newcomer.id}`))["/admin/users"]).toBe(1);
    await app.as(admin).get("/admin/users");
    expect(await app.db`select seen_at = now() as "startsAgain" from public.admin_badge_seen where profile_id = ${admin.id} and page = 'users'`).toEqual([{ startsAgain: true }]);
  }));

  test("Sessions counts those put on the calendar, not drafts, and a repeating one once", () => inApp(async (app) => {
    const [admin, host] = [await app.admin(), await app.member()];
    await save(app, admin, ["sessions"]);
    await earlier(app, admin);
    await app.session({ host, published: false });
    expect((await numbers(app, admin))["/admin/sessions"]).toBe(0);
    await app.session({ host });
    const series = [await app.session({ host }), await app.session({ host })];
    await app.db`update public.sessions set series_id = gen_random_uuid() where id = ${series[0]!}`;
    await app.db`update public.sessions set series_id = (select series_id from public.sessions where id = ${series[0]!}) where id = ${series[1]!}`;
    // Half an hour ago: after what was seen, and before the page is opened.
    await app.db`update public.change_log set at = now() - interval '30 minutes' where table_name = 'sessions' and row_id in (select id::text from public.sessions where edition_id = ${(await app.edition()).id})`;
    expect((await numbers(app, admin))["/admin/sessions"]).toBe(2);
    expect((await numbers(app, admin, "/admin/sessions"))["/admin/sessions"]).toBe(0);
  }));

  test("each feedback form clears by itself, and Forms and its menu say which has something new", () => inApp(async (app) => {
    const [admin, host, guest] = [await app.admin(), await app.member(), await app.member()];
    const sessionId = await app.session({ host });
    await app.db`insert into public.session_harvests (session_id, profile_id, takeaway, submitted_at) values (${sessionId}, ${guest.id}, 'Rest', now() - interval '30 minutes')`;
    expect((await formNumbers(app, admin)).harvest).toBe(0);
    await save(app, admin, ["feedback"]);
    await earlier(app, admin);
    expect((await numbers(app, admin))["/admin/forms"]).toBe(1);
    expect(await formNumbers(app, admin)).toMatchObject({ harvest: 1, "host-feedback": 0 });
    expect((await app.as(admin).get("/admin/forms")).text).toContain("1 new");
    expect((await numbers(app, admin, "/admin/forms/submissions/host"))["/admin/forms"]).toBe(1);
    expect((await numbers(app, admin, "/admin/forms/submissions/harvest"))["/admin/forms"]).toBe(0);
    expect((await app.as(admin).get("/admin/forms")).text).not.toContain("1 new");
  }));
});

describe("the Insights badge", () => {
  test("counts what Summary says needs attention, unless it's off", () => inApp(async (app) => {
    const [admin, host] = [await app.admin(), await app.member()];
    const soon = new Date(Date.now() + 24 * 3_600_000);
    const sessionId = await app.session({ host });
    await app.db`update public.sessions set starts_at = ${soon}, ends_at = ${new Date(soon.getTime() + 3_600_000)}, meeting_link = null where id = ${sessionId}`;
    const count = async () => (await app.as(admin).get("/admin/insights-badge")).data("routes/admin/insights-badge").count;
    const { attention } = (await app.as(admin).get("/admin/insights/summary")).data("routes/admin/insights-summary");
    expect(attention.length).toBeGreaterThan(0);
    expect(await count()).toBe(attention.length);
    await save(app, admin, ["tasks"]);
    expect(await count()).toBe(0);
  }));

  test("is only for roles that see insights", () => inApp(async (app) => {
    expect((await app.as(await app.helper(["website"])).get("/admin/insights-badge")).status).toBe(403);
  }));
});
