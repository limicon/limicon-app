import { describe, expect, test } from "vitest";

import { PAGE_ROUTES } from "../../lib/analytics";
import { rollUpAnalytics } from "../../lib/analytics-totals.server";
import { cancelRsvp } from "../../lib/rsvps.server";
import { allRoutes, connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const SAME = { "Sec-Fetch-Site": "same-origin" };
const turnOn = async (app: TestApp) => {
  const { id } = await app.edition();
  await app.db`update public.editions set analytics_on = true where id = ${id}`;
  return id;
};
const send = (app: TestApp, who: Person | null, event: object, headers: Record<string, string> = SAME) =>
  app.as(who).post("/api/events", JSON.stringify(event), { headers });
const view = (route = "/members", props: object = { width: "large" }) => ({ name: "page_viewed", route, props });
const events = (app: TestApp) => app.db`
  select a.name, a.profile_id, a.signed_in, a.route, a.session_id, a.props from public.analytics_events a
  join public.editions e on e.id = a.edition_id where e.id = (select id from public.editions order by year desc limit 1) order by a.id
`;

test("every page of the public site and Members area is one the catalogue knows", async () => {
  const pages: string[] = [];
  for (const route of allRoutes) {
    if (!/^routes\/(public|members)\//.test(route.id) || route.id.endsWith("/layout")) continue;
    if ((await route.load()).default) pages.push(route.pattern === "/" ? "/" : route.pattern.replace(/\/$/, ""));
  }
  expect([...PAGE_ROUTES].sort()).toEqual(pages.sort());
});

describe("recording what's opened", () => {
  test("says who, and nothing at all until an admin turns it on", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await send(app, ada, view())).status).toBe(204);
    expect(await events(app)).toHaveLength(0);
    expect((await app.as(ada).get("/members")).html).not.toContain("data-analytics");
    await turnOn(app);
    expect((await app.as(ada).get("/members")).html).toContain("data-analytics");
    expect((await send(app, ada, view("/members", { width: "small", view: "dreamy" }))).status).toBe(204);
    await send(app, null, view("/faq", { width: "small", from: "search" }));
    expect(await events(app)).toMatchObject([
      { name: "page_viewed", profile_id: ada.id, signed_in: true, route: "/members", props: { width: "small", view: "dreamy" } },
      { name: "page_viewed", profile_id: null, signed_in: false, route: "/faq" },
    ]);
  }));

  test("leaves out who for members who opted out and browsers that ask not to be tracked", () => inApp(async (app) => {
    await turnOn(app);
    const [ada, grace] = [await app.member(), await app.member()];
    await app.as(ada).post("/members/settings", { countVisitsShown: "1" });
    await send(app, ada, view());
    await send(app, grace, view(), { ...SAME, "Sec-GPC": "1" });
    expect(await events(app)).toMatchObject([{ profile_id: null, signed_in: true }, { profile_id: null, signed_in: true }]);
  }));

  test("a settings page from before the choice existed doesn't opt anyone out", () => inApp(async (app) => {
    const ada = await app.member();
    await app.as(ada).post("/members/settings", { showEmail: true });
    expect(await app.db`select count_visits from public.profiles where id = ${ada.id}`).toEqual([{ count_visits: true }]);
  }));

  test("takes only this site's own requests, from people who could have opened the page", () => inApp(async (app) => {
    await turnOn(app);
    const ada = await app.member();
    expect((await send(app, ada, view(), {})).status).toBe(403);
    expect((await send(app, ada, view(), { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await send(app, null, view())).status).toBe(400);
    expect((await send(app, ada, { name: "signed_in", props: {} })).status).toBe(400);
    expect((await send(app, ada, { ...view(), padding: "x".repeat(3000) })).status).toBe(413);
    app.env.EVENTS_LIMIT = { limit: async () => ({ success: false }) };
    expect((await send(app, ada, view())).status).toBe(429);
    await app.db`update public.profiles set deactivated_at = now() where id = ${ada.id}`;
    delete app.env.EVENTS_LIMIT;
    expect((await send(app, ada, view())).status).toBe(204);
    expect(await events(app)).toHaveLength(0);
  }));
});

describe("what the server records", () => {
  test("a refused form keeps its fields, never what was typed", () => inApp(async (app) => {
    await turnOn(app);
    const ada = await app.member();
    const { id } = await app.edition();
    await app.db`update public.editions set host_form_open = true where id = ${id}`;
    await app.db`insert into public.host_guideline_acceptances (profile_id, edition_id) values (${ada.id}, ${id})`;
    const page = await app.as(ada).post("/members/host/new", { intent: "publish", title: "", description: "my private idea" });
    expect(page.status).toBe(400);
    const [event] = await events(app);
    expect(event).toMatchObject({ name: "form_rejected", profile_id: ada.id, props: { form: "session", fields: expect.arrayContaining(["title"]) } });
    expect(JSON.stringify(event)).not.toContain("my private idea");
  }));

  test("asking to sign in and a link that fails say nothing about who", () => inApp(async (app) => {
    await turnOn(app);
    await app.visitor.post("/sign-in", { email: "not an address" });
    await app.visitor.get("/auth/callback");
    expect(await events(app)).toMatchObject([
      { name: "sign_in_requested", profile_id: null, signed_in: false, props: { method: "email", ok: false } },
      { name: "sign_in_failed", profile_id: null, props: { reason: "no_code" } },
    ]);
  }));

  test("a full session that refuses someone, and the place that opens for someone waiting", () => inApp(async (app) => {
    await turnOn(app);
    const [ada, grace, edith] = [await app.member(), await app.member(), await app.member()];
    const id = await app.session({ host: edith });
    await app.db`update public.sessions set max_participants = 1 where id = ${id}`;
    await app.rsvp(ada, id);
    await app.as(grace).post(`/members/schedule/${id}`, { intent: "rsvp" });
    await app.rsvp(grace, id, "waitlisted");
    await cancelRsvp(app.db, { sessionId: id, userId: ada.id });
    expect(await events(app)).toMatchObject([
      { name: "rsvp_refused", profile_id: grace.id, session_id: id },
      { name: "rsvp_promoted", profile_id: grace.id, session_id: id },
    ]);
  }));

  test("a member search counts its results, not its words", () => inApp(async (app) => {
    await turnOn(app);
    const ada = await app.member();
    await app.as(ada).get("/members/people?q=zebra+keeper");
    const [event] = await events(app);
    expect(event).toMatchObject({ name: "member_search", props: { source: "words", results: 0, seconds: expect.any(Number) } });
    expect(JSON.stringify(event)).not.toContain("zebra");
  }));
});

describe("the daily totals", () => {
  const NOW = new Date("2031-05-15T09:20:00Z");
  const add = (app: TestApp, edition: number, who: Person | null, at: string, props: object) => app.db`
    insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, at, props)
    values (${edition}, ${who?.id ?? null}, ${who !== null}, 'page_viewed', '/members', ${at}, ${app.db.json(props as never)})
  `;
  const totals = (app: TestApp, edition: number) => app.db`
    select period, starts_on::text as day, route, dimension, team, events, people from public.analytics_totals where edition_id = ${edition} order by period, day, name, route, dimension, team
  `;

  test("count each view on phones apart from computers, the team apart, and the same when run twice", () => inApp(async (app) => {
    const { id } = await app.edition();
    const [ada, grace, admin] = [await app.member(), await app.member(), await app.admin()];
    // Late on the 13th in Toronto, already the 14th in UTC.
    await add(app, id, ada, "2031-05-14T02:00:00Z", { width: "small", view: "dreamy" });
    await add(app, id, ada, "2031-05-13T18:00:00Z", { width: "large", view: "immersive" });
    await add(app, id, grace, "2031-05-13T18:00:00Z", { width: "medium", view: "immersive" });
    await add(app, id, grace, "2031-05-13T19:00:00Z", { width: "medium", view: "immersive" });
    await add(app, id, admin, "2031-05-13T18:00:00Z", { width: "large", view: "simple" });
    // Today isn't over, so it waits.
    await add(app, id, ada, "2031-05-15T08:00:00Z", { width: "small", view: "simple" });
    await rollUpAnalytics(app.db, NOW);
    const first = await totals(app, id);
    const day = first.filter((row) => row.period === "day");
    expect(day.every((row) => row.day === "2031-05-13")).toBe(true);
    expect(day.filter((row) => row.dimension.startsWith("view:")).map((r) => [r.dimension, r.team, r.events, r.people])).toEqual([
      ["view:dreamy:phone", false, 1, 1],
      ["view:immersive:desktop", false, 3, 2],
      ["view:simple:desktop", true, 1, 1],
    ]);
    expect(day.find((row) => !row.route && !row.dimension && !row.team)).toMatchObject({ events: 4, people: 2 });
    expect(new Set(first.map((row) => row.period))).toEqual(new Set(["day", "week", "edition"]));
    await rollUpAnalytics(app.db, NOW);
    expect(await totals(app, id)).toEqual(first);
  }));

  test("stay after an edition's events are deleted, 90 days past its last day", () => inApp(async (app) => {
    const { id } = await app.edition();
    const ada = await app.member();
    await app.db`update public.editions set starts_on = '2031-05-10', ends_on = '2031-05-14' where id = ${id}`;
    await add(app, id, ada, "2031-05-13T18:00:00Z", { width: "small", view: "dreamy" });
    await rollUpAnalytics(app.db, NOW);
    const before = await totals(app, id);
    expect(before.length).toBeGreaterThan(0);
    await rollUpAnalytics(app.db, new Date("2031-08-12T12:00:00Z"));
    expect(await events(app)).toHaveLength(1);
    await rollUpAnalytics(app.db, new Date("2031-08-13T12:00:00Z"));
    expect(await events(app)).toHaveLength(0);
    await add(app, id, ada, "2031-08-14T18:00:00Z", { width: "small", view: "simple" });
    await rollUpAnalytics(app.db, new Date("2031-08-15T12:00:00Z"));
    const after = await totals(app, id);
    expect(after.filter((row) => row.period !== "day" || row.day < "2031-08-01")).toEqual(before);
    expect(after.some((row) => row.period === "day" && row.day === "2031-08-14")).toBe(true);
  }));
});
