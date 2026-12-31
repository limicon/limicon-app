import { describe, expect, test } from "vitest";

import { rollUpAnalytics } from "../../lib/analytics-totals.server";
import { getFeatures, getViews } from "../../lib/insight-features.server";
import { getRecording } from "../../lib/insight-funnels.server";
import { readFilters } from "../../lib/insights";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const FEATURES = "routes/admin/insights-features";
const view = (app: TestApp, edition: number, who: Person, props: object, name = "page_viewed", at = new Date()) => app.db`
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, props, at)
  values (${edition}, ${who.id}, true, ${name}, ${name === "page_viewed" ? "/members/content" : null}, ${app.db.json(props as never)}, ${at})
`;
const members = (app: TestApp, count: number) => Promise.all(Array.from({ length: count }, () => app.member()));

describe("which view people use", () => {
  test("counts phones and computers apart, and says too few people are too few", () => inApp(async (app) => {
    const { id } = await app.edition();
    const reader = await app.helper(["insights"]);
    const everyone = await members(app, 12);
    // Everyone uses Immersive on a computer, and all but one of them Dreamy on a phone; two try Simple there.
    for (const who of everyone) await view(app, id, who, { width: "large", view: "immersive" });
    for (const who of everyone.slice(1)) await view(app, id, who, { width: "small", view: "dreamy" });
    for (const who of everyone.slice(0, 2)) await view(app, id, who, { width: "small", view: "simple" });
    await view(app, id, everyone[0]!, { width: "medium", view: "dreamy" }, "experience_chosen");
    // The reader is on the team, so they aren't counted.
    await view(app, id, reader, { width: "small", view: "dreamy" });

    const page = await app.as(reader).get("/admin/insights/features");
    expect(page.data(FEATURES).views).toEqual({
      phone: { people: 12, views: [{ view: "simple", people: null, chose: 0 }, { view: "dreamy", people: 11, chose: 0 }] },
      desktop: { people: 12, views: [{ view: "simple", people: 0, chose: 0 }, { view: "dreamy", people: 0, chose: null }, { view: "immersive", people: 12, chose: 0 }] },
    });
    expect(page.text).toMatch(/On phones.*Simple\s+Fewer than 5.*Dreamy\s+11 of 12 \(92%\).*On computers.*Immersive\s+12 of 12 \(100%\)/s);
    for (const who of everyone) expect(page.html).not.toContain(who.id);
    expect((await app.as(reader).get("/admin/insights/features?team=1")).data(FEATURES).views.phone.people).toBe(13);
  }));

  test("comes from the kept totals once the events are gone", () => inApp(async (app) => {
    const { id, year } = await app.edition();
    for (const who of await members(app, 6)) await view(app, id, who, { width: "small", view: "dreamy" }, "page_viewed", new Date(`${year}-03-21T15:00:00Z`));
    await rollUpAnalytics(app.db, new Date(`${year}-04-01T12:00:00Z`));
    const later = new Date(`${year}-08-01T12:00:00Z`);
    await rollUpAnalytics(app.db, later);
    const recording = await getRecording(app.db, id, later);
    expect(recording).toEqual({ since: null, over: true });
    const all = readFilters(new URLSearchParams());
    expect((await getViews(app.db, id, all, recording)).phone).toEqual({ people: null, views: [{ view: "simple", people: 0, chose: 0 }, { view: "dreamy", people: 6, chose: 0 }] });
    const features = await getFeatures(app.db, id, all, recording, later);
    expect(features.find((f) => f.key === "content")).toMatchObject({ used: 6, could: null, week: null });
    expect(features.find((f) => f.key === "filters")!.used).toBeNull();
  }));
});

describe("which features people use", () => {
  test("counts them out of the people who could, leaving out those who don't want their visits counted", () => inApp(async (app) => {
    const { id } = await app.edition();
    const [ada, grace, edith] = await members(app, 3) as [Person, Person, Person];
    const visitor = await app.person();
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    await app.db`update public.profiles set count_visits = false where id = ${edith.id}`;
    await app.db`update public.profiles set headline = 'Beekeeper' where id = ${ada.id}`;
    await view(app, id, ada, { width: "large" }, "page_viewed", ago(1));
    await view(app, id, grace, { width: "large" }, "page_viewed", ago(10));
    await view(app, id, visitor, { width: "large" });
    await view(app, id, ada, { view: "mine", layout: "list", filters: [] }, "schedule_filtered");
    await view(app, id, grace, { view: "all", layout: "list", filters: ["type"], type: "dialog" }, "schedule_filtered");
    const session = await app.session({ host: ada, coHosts: [grace] });
    await app.db`update public.sessions set created_by = ${ada.id} where id = ${session}`;
    const page = await app.as(await app.admin()).get("/admin/insights/features");
    const use = (key: string) => { const f = page.data(FEATURES).features.find((x: { key: string }) => x.key === key); return [f.used, f.could, f.week]; };
    expect(use("content")).toEqual([2, 2, { now: 1, before: 1 }]);
    expect(use("mine").slice(0, 2)).toEqual([1, 2]);
    expect(use("filters").slice(0, 2)).toEqual([1, 2]);
    expect(use("profile")).toEqual([1, 3, null]);
    expect(use("co_hosts")).toEqual([1, 1, null]);
    expect(use("map").slice(0, 2)).toEqual([0, 2]);
  }));

  test("says what isn't recorded instead of showing nobody", () => inApp(async (app) => {
    const page = await app.as(await app.admin()).get("/admin/insights/features");
    expect(page.text).toContain("What people open and choose isn't recorded yet.");
    expect(page.data(FEATURES).features.find((f: { key: string }) => f.key === "content")).toMatchObject({ used: null, week: null });
  }));
});

describe("the pages", () => {
  test("open from the menu for roles that see insights, and the menu leaves them out for others", () => inApp(async (app) => {
    const [reader, other] = [await app.helper(["insights"]), await app.helper(["website"])];
    expect((await app.as(reader).get("/admin/insights")).location).toBe("/admin/insights/summary");
    expect((await app.as(reader).get("/admin")).html).toContain('href="/admin/insights"');
    expect((await app.as(other).get("/admin")).html).not.toContain('href="/admin/insights"');
  }));

  test("sum up the edition, with where people stop and each week, keeping the dates chosen elsewhere", () => inApp(async (app) => {
    const { id } = await app.edition();
    // With a Limicon before it, accounts made earlier, such as other runs', aren't counted as registering for this one.
    await app.newEdition();
    const reader = await app.helper(["insights"]);
    for (const who of await members(app, 12)) await view(app, id, who, { width: "small", view: "dreamy" });
    const page = await app.as(reader).get("/admin/insights/summary?range=7");
    expect(page.text).toMatch(/Active members\s+12\s+in the last 7 days, of 12 ticket holders \(100%\)/);
    expect(page.text).toContain("Nothing to compare with until two weeks have been recorded.");
    expect(page.text).toMatch(/Registering\s+There isn't enough data yet/);
    expect(page.text).toMatch(/Week by week.*New ticket holders.*This week/s);
    expect(page.html).toContain('<input type="hidden" name="range" value="7"/>');
    const csv = await app.as(reader).get("/admin/insights.csv?page=summary");
    expect(csv.html).toContain("Week of,Active members,New ticket holders,Sessions published,RSVPs,Session Participant Feedback");
    expect(csv.html.trim().split("\n").at(-1)).toMatch(/^\d{4}-\d\d-\d\d,12,12,0,0,0\s*$/);
  }));

  test("say whether Community is a conversation, naming nobody", () => inApp(async (app) => {
    const { id, year } = await app.edition();
    const at = new Date(`${year}-03-10T17:00:00Z`);
    const reader = await app.helper(["insights"]);
    const everyone = await members(app, 12);
    for (const who of everyone) await app.db`insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, at) values (${id}, ${who.id}, true, 'page_viewed', '/members/community', ${at})`;
    for (const who of everyone.slice(0, 3)) await app.db`insert into public.community_posts (author_id, body, created_at) values (${who.id}, 'A secret worry', ${at})`;
    const page = await app.as(reader).get("/admin/insights/community");
    expect(page.text).toContain("9 of 12 (75%) who opened Community only read it.");
    expect(page.text).toMatch(/Posted\s+3 \(25%\)/);
    expect(page.text).toContain("Fewer than 10 people have posted");
    for (const who of everyone) expect(page.html).not.toContain(who.id);
    expect(page.html).not.toContain("A secret worry");
    const csv = await app.as(reader).get("/admin/insights.csv?page=community");
    expect(csv.html).toContain("People,Only read it,9,12,75");
  }));

  test("say who hasn't come in, where people come from and what needs attention, naming nobody and quoting nothing", () => inApp(async (app) => {
    const { id } = await app.edition();
    const reader = await app.helper(["insights"]);
    const everyone = await members(app, 12);
    await app.db`update public.tickets set created_at = ${new Date(Date.now() - 20 * 86_400_000)} where edition_id = ${id}`;
    await view(app, id, everyone[0]!, { width: "large" }, "page_viewed", new Date(Date.now() - 20 * 86_400_000));
    for (const who of everyone.slice(0, 6)) await app.db`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${who.id}, ${id}, 'heard_about', 'My friend Zebedee')`;

    const page = await app.as(reader).get("/admin/insights/registration");
    expect(page.text).toMatch(/Never · over a week\s+11 \(92%\)/);
    expect(page.text).toContain("11 people might need a welcome email.");
    expect(page.text).toMatch(/A friend or someone they know\s+6/);
    expect(page.html).not.toContain("Zebedee");
    for (const who of everyone) expect(page.html).not.toContain(who.id);
    const csv = async (part: string) => (await app.as(reader).get(`/admin/insights.csv?page=${part}`)).html;
    expect(await csv("returning")).toContain('"Never, ticket over a week old",11,12,92');
    expect(await csv("sources")).toContain("Say they heard from,A friend or someone they know,6,6,");

    const summary = await app.as(reader).get("/admin/insights/summary");
    expect(summary.text).toContain("11 of 12 (92%) ticket holders have had a ticket for over a week and haven't opened the Members area.");
  }));

  test("say which sessions are wanted, naming no members", () => inApp(async (app) => {
    const reader = await app.helper(["insights"]);
    const [host, guest] = await members(app, 2) as [Person, Person];
    const session = await app.session({ host, types: ["practice"], startsAt: new Date(Date.now() + 48 * 3600_000) });
    await app.session({ host, title: "Nobody yet", startsAt: new Date(Date.now() + 48 * 3600_000) });
    await app.rsvp(guest, session);
    const page = await app.as(reader).get("/admin/insights/sessions");
    expect(page.text).toMatch(/Practice\/\s*Ritual\s+1\s+1\s+1/);
    expect(page.text).toMatch(/with no RSVPs.*Nobody yet, /s);
    for (const who of [host, guest]) expect(page.html).not.toContain(who.id);
    expect((await app.as(reader).get("/admin/insights.csv?page=demand")).html).toContain("Type,Practice/Ritual,1,1,1,");
  }));

  test("say how many of the forms asked for were sent, and never what they say", () => inApp(async (app) => {
    const reader = await app.helper(["insights"]);
    const [host, guest] = await members(app, 2) as [Person, Person];
    const session = await app.session({ host, startsAt: new Date(Date.now() - 48 * 3600_000) });
    await app.db`insert into public.session_rsvps (session_id, profile_id, status) values (${session}, ${guest.id}, 'registered')`;
    await app.db`insert into public.session_harvests (session_id, profile_id, takeaway) values (${session}, ${guest.id}, 'A secret worry')`;
    const page = await app.as(reader).get("/admin/insights/forms");
    expect(page.text).toContain("1 of 1 sent.");
    expect(page.text).toContain("0 of 1 sent.");
    expect(page.text).toMatch(/How soon after the session: in 1 to 3 days, 1\./);
    expect(page.html).not.toContain("A secret worry");
    for (const who of [host, guest]) expect(page.html).not.toContain(who.id);
    expect((await app.as(reader).get("/admin/insights.csv?page=forms")).html).toContain("Session Participant Feedback,Sent,1,1,");
  }));

  test("show the funnels, with steps that aren't recorded grayed out, and link to unfinished checkouts only for roles that see orders", () => inApp(async (app) => {
    const [reader, clerk] = [await app.helper(["insights"]), await app.helper(["insights", "orders"])];
    const page = await app.as(reader).get("/admin/insights/registration");
    expect(page.text).toMatch(/Opened the Members area\s+Not recorded yet/);
    expect(page.html).not.toContain("ticket=pending");
    expect((await app.as(clerk).get("/admin/insights/registration")).html).toContain("ticket=pending");
    const sessions = await app.as(reader).get("/admin/insights/sessions?range=30&team=1");
    expect(sessions.text).toMatch(/Hosting a session.*Attending a session/s);
    // Moving between pages keeps the choices.
    expect(sessions.html).toContain('href="/admin/insights/features?range=30&amp;team=1"');
  }));

  test("download the same figures, small groups hidden", () => inApp(async (app) => {
    const { id } = await app.edition();
    const admin = await app.admin();
    for (const who of await members(app, 2)) await view(app, id, who, { width: "small", view: "dreamy" });
    const features = await app.as(admin).get("/admin/insights.csv?page=features");
    expect(features.html).toContain("Dreamy view,On phones,,Fewer than 5,");
    const hosting = await app.as(admin).get("/admin/insights.csv?page=sessions");
    expect(hosting.html).toContain("Funnel,Step,Reached,Continued,Stopped,Stopped (%),In progress,Can't tell");
    expect(hosting.html).toContain("Attending,Opened the schedule,0,");
  }));
});
