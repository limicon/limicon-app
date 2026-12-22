import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const HOME = "routes/members/home";
const HOUR = 3600_000;
const fromNow = (hours: number) => new Date(Date.now() + hours * HOUR);
const home = async (app: TestApp, who: Person, query = "") => (await app.as(who).get(`/members${query}`)).data(HOME);
const titles = (items: { text: string }[]) => items.map((item) => item.text);

describe("Members home", () => {
  test("lists published sessions in the next 24 hours, with who hosts and whether the member is going", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member(), await app.member({ first: "Grace" }), await app.member({ first: "Lin" })];
    const going = await app.session({ host: grace, coHosts: [lin], title: "Going", startsAt: fromNow(2) });
    const waiting = await app.session({ host: grace, title: "Waiting", startsAt: fromNow(3) });
    await app.session({ host: ada, title: "Mine", startsAt: fromNow(4) });
    await app.session({ host: grace, title: "Draft", startsAt: fromNow(5), published: false });
    await app.session({ host: grace, title: "Later", startsAt: fromNow(30) });
    await app.session({ host: grace, title: "Started", startsAt: fromNow(-0.5) });
    await app.rsvp(ada, going);
    await app.rsvp(ada, waiting, "waitlisted");
    const { widgets } = await home(app, ada);
    expect(widgets.upcoming.map((s: { text: string; who: string; going: boolean }) => [s.text, s.who, s.going])).toEqual([
      ["Going", "with Grace Example, Lin Example", true], ["Waiting", "with Grace Example", false], ["Mine", "with Pat Example", true],
    ]);
    expect(titles(widgets.newSessions)).toContain("Later");
    expect(titles(widgets.newSessions)).not.toContain("Draft");
  }));

  test("counts who joined, leaving out people who don't list themselves and the member", () => inApp(async (app) => {
    const ada = await app.member();
    for (let i = 0; i < 7; i++) await app.member({ first: `New ${i}` });
    const [shy, refunded] = [await app.member({ first: "Shy" }), await app.person({ first: "Refunded" })];
    await app.db`update public.profiles set show_in_directory = false where id = ${shy.id}`;
    await app.ticket(refunded, "refunded");
    const page = await app.as(ada).get("/members");
    const { widgets, joinedTotal } = page.data(HOME);
    expect(joinedTotal).toBe(7);
    expect(widgets.joined).toHaveLength(6);
    expect(page.text).toContain("and 1 more: see who’s new");
    expect(titles(widgets.joined).every((name) => name.startsWith("New"))).toBe(true);
  }));

  test("says what others did about the member's posts, and only to them", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member({ first: "Grace" })];
    const words = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
    await app.as(ada).post("/members/community", { intent: "post", doc: words("A post") });
    const [post] = await app.db`select id from public.community_posts where author_id = ${ada.id}`;
    await app.as(grace).post("/members/community", { intent: "comment", id: post!.id, doc: words("Nice") });
    expect((await home(app, ada)).widgets.mentions).toMatchObject([{ who: "Grace Example", text: "commented on your post", href: `/members/community?post=${post!.id}` }]);
    expect((await home(app, grace)).widgets.mentions).toEqual([]);
  }));

  test("asks a host for their feedback once their session has ended, noting a draft", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const ended = await app.session({ host: ada, title: "Fireside", startsAt: fromNow(-5) });
    await app.session({ host: ada, title: "Tomorrow", startsAt: fromNow(20) });
    const { waiting } = await home(app, ada);
    expect(waiting.length).toBeGreaterThan(0);
    for (const form of waiting) expect(form).toMatchObject({ text: expect.stringContaining("for Fireside"), href: expect.stringMatching(new RegExp(`^/members/feedback/\\w+/${ended}$`)) });
    expect((await home(app, grace)).waiting).toEqual([]);
  }));

  test("points to Liminal Calendar once Limicon has ended", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await app.as(ada).get("/members")).text).not.toContain("has ended");
    const { id } = await app.edition();
    await app.db`update public.editions set starts_at = now() - interval '9 days', ends_at = now() - interval '1 day' where id = ${id}`;
    expect((await app.as(ada).get("/members")).text).toContain("For year-round events, visit Liminal Calendar");
  }));

  test("says which form is closed when its address sent the member here, and nothing for an unknown one", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await home(app, ada, "?closed=incident")).closedTitle).toBe("Incident Report");
    expect((await home(app, ada, "?closed=nonsense")).closedTitle).toBeNull();
  }));
});

test("the dashboard keeps the member's widgets in order, dropping any it doesn't know", () => inApp(async (app) => {
  const [ada, grace] = [await app.member(), await app.member()];
  const usual = (await home(app, grace)).order;
  const saved = await app.as(ada).post("/members/dashboard", { widget: ["posts", "upcoming", "posts", "weather"] });
  expect(saved.json()).toEqual({ ok: true, widgets: ["posts", "upcoming"] });
  expect((await home(app, ada)).order).toEqual(["posts", "upcoming"]);
  expect((await app.as(ada).post("/members/dashboard", {})).json()).toEqual({ ok: true, widgets: [] });
  expect((await home(app, ada)).order).toEqual([]);
  expect((await home(app, grace)).order).toEqual(usual);
}));

test("the member's experience is saved, and one that doesn't exist is refused", () => inApp(async (app) => {
  const ada = await app.member();
  const experience = async () => (await app.as(ada).get("/members")).data("routes/members/layout").experience;
  expect(await experience()).toBeNull();
  expect((await app.as(ada).post("/members/experience", { experience: "immersive" })).json()).toEqual({ ok: true });
  for (const wrong of ["psychedelic", ""]) expect((await app.as(ada).post("/members/experience", { experience: wrong })).status).toBe(400);
  expect(await experience()).toBe("immersive");
}));

describe("the welcome tour", () => {
  test("picks up at the stop where the member left it, and never opens again once over", () => inApp(async (app) => {
    const ada = await app.member();
    await app.db`update public.registrations set welcome_step = 'tour' where profile_id = ${ada.id}`;
    const save = async (intent: string, stop?: string) => (await app.as(ada).post("/members/tour", { intent, stop })).status;
    expect((await home(app, ada)).tourStop).toBe(0);
    expect(await save("tour-stop", "2")).toBe(200);
    for (const stop of ["-1", "1.5", "99", "two"]) expect(await save("tour-stop", stop), stop).toBe(400);
    expect(await save("tour-pause", "1")).toBe(400);
    expect((await home(app, ada)).tourStop).toBe(2);
    expect(await save("tour-end")).toBe(200);
    expect((await home(app, ada)).tourStop).toBeNull();
    expect(await save("tour-stop", "1")).toBe(200);
    expect((await home(app, ada)).tourStop).toBeNull();
  }));
});

describe("the Members menu", () => {
  test("leaves out Host and Schedule once Limicon has ended, except for admins", () => inApp(async (app) => {
    const [ada, boss] = [await app.member(), await app.admin()];
    const { id } = await app.edition();
    await app.db`update public.editions set host_form_open = true where id = ${id}`;
    const menu = async (who: Person) => {
      const { canHost, scheduleClosed } = (await app.as(who).get("/members/settings")).data("routes/members/layout");
      return { canHost, scheduleClosed };
    };
    expect(await menu(ada)).toEqual({ canHost: true, scheduleClosed: false });
    await app.db`update public.editions set starts_at = now() - interval '9 days', ends_at = now() - interval '1 day' where id = ${id}`;
    expect(await menu(ada)).toEqual({ canHost: false, scheduleClosed: true });
    expect(await menu(boss)).toEqual({ canHost: true, scheduleClosed: false });
  }));

  test("leaves the open chat's messages out of the count", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member(), await app.member(), await app.member()];
    const doc = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] });
    for (const from of [grace, lin]) await app.as(from).post(`/members/chats/${ada.id}`, { doc });
    const unread = async (path: string) => (await app.as(ada).get(path)).data("routes/members/layout").alerts.messages;
    expect(await unread("/members/chats")).toBe(2);
    expect(await unread(`/members/chats/${grace.id}`)).toBe(1);
  }));
});
