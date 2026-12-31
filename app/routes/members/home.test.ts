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
  test("lists published sessions under way or starting within the hour, with who hosts and the member's place", () => inApp(async (app) => {
    const [ada, grace, lin] = [await app.member(), await app.member({ first: "Grace" }), await app.member({ first: "Lin" })];
    await app.session({ host: grace, title: "Over", startsAt: fromNow(-3) });
    await app.session({ host: grace, coHosts: [lin], title: "On", startsAt: fromNow(-0.5) });
    const going = await app.session({ host: grace, title: "Going", startsAt: fromNow(2) });
    await app.session({ host: ada, title: "Mine", startsAt: fromNow(4), types: ["in_person"] });
    await app.session({ host: grace, title: "Draft", startsAt: fromNow(5), published: false });
    await app.rsvp(ada, going);
    const page = await app.as(ada).get("/members");
    const { soon, newSessions } = page.data(HOME);
    expect(soon.map((s: { title: string; hosts: string[]; mine: string | null; hasMeetingLink: boolean }) => [s.title, s.hosts, s.mine, s.hasMeetingLink])).toEqual([
      ["On", ["Grace Example", "Lin Example"], null, true], ["Going", ["Grace Example"], "registered", true], ["Mine", ["Pat Example"], "hosting", false],
    ]);
    expect(page.text).toContain("RSVP & Join");
    const box = (html: string) => html.slice(html.indexOf('aria-label="What’s happening at Limicon right now?"')).split("</section>")[0]!;
    expect(box(page.html)).toContain(">On<");
    expect(box(page.html)).not.toContain(">Going<");
    await app.db`delete from public.sessions where title = 'On'`;
    expect(box((await app.as(ada).get("/members")).html)).toContain("Nothing is on right now or starting in the next hour.");
    await app.session({ host: grace, title: "Within the hour", startsAt: fromNow(0.75) });
    expect(box((await app.as(ada).get("/members")).html)).toContain(">Within the hour<");
    // The meeting's own address stays off the page.
    expect(page.html).not.toContain("meet.example.org");
    // New to the member: not their own, a draft or one that's over.
    expect(newSessions.total).toBe(2);
    expect(titles(newSessions.items).sort()).toEqual(["Going", "On"]);
  }));

  test("counts who joined, leaving out people who don't list themselves and the member, and leads to the Members page, which shows them at the top", () => inApp(async (app) => {
    const ada = await app.member();
    for (let i = 0; i < 5; i++) await app.member({ first: `New ${i}` });
    const [shy, refunded] = [await app.member({ first: "Shy" }), await app.person({ first: "Refunded" })];
    await app.db`update public.profiles set show_in_directory = false where id = ${shy.id}`;
    await app.ticket(refunded, "refunded");
    const page = await app.as(ada).get("/members");
    const { joined } = page.data(HOME);
    expect(joined.total).toBe(5);
    expect(joined.items).toHaveLength(3);
    expect(page.text).toContain("and 2 more: See who’s new");
    expect(page.html).not.toContain("/members/people?sort=");
    expect(titles((await app.as(ada).get("/members/people")).data("routes/members/people").newcomers.members)).toHaveLength(5);
    expect(titles(joined.items).every((name) => name.startsWith("New"))).toBe(true);
    const list = await app.as(ada).get("/members/people?sort=joined");
    expect(list.data("routes/members/people")).toMatchObject({ sort: "joined" });
    expect(list.text).toContain("Joined just now");
    expect((await app.as(ada).get("/members/people?sort=nonsense")).data("routes/members/people").sort).toBe("name");
  }));

  test("shows matches only to members AI may match", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    await app.db`update public.profiles set ai_integration = 'full' where id = ${ada.id}`;
    await app.db`update public.profiles set ai_integration = 'none' where id = ${grace.id}`;
    expect((await app.as(ada).get("/members")).text).toContain("My matches");
    expect((await app.as(grace).get("/members")).text).not.toContain("My matches");
    expect((await app.as(grace).get("/members/people/matches/changes")).json()).toEqual({ status: "opted-out" });
  }));

  test("asks a host for their feedback once their session has ended, and lists all three forms to everyone", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const ended = await app.session({ host: ada, title: "Fireside", startsAt: fromNow(-5) });
    await app.session({ host: ada, title: "Tomorrow", startsAt: fromNow(20) });
    type Form = { kind: string; waiting: { text: string; href: string }[] };
    const { harvest } = (await home(app, ada)) as { harvest: Form[] };
    expect(harvest.map((form) => [form.kind, form.waiting.map((w) => [w.text, w.href])])).toEqual([
      ["host", [["Fireside", `/members/feedback/host/${ended}`]]], ["harvest", []], ["content", [["Fireside", `/members/feedback/content/${ended}`]]],
    ]);
    const other = await app.as(grace).get("/members");
    expect((other.data(HOME).harvest as Form[]).map((form) => form.waiting.length)).toEqual([0, 0, 0]);
    expect(other.text).toContain("Go to Stitchfest");
    for (const title of ["Session Host Feedback", "Session Participant Feedback", "Submit Session Content", "Stitchfest", "Coming Soon", "Choose Your Own Adventure"]) expect(other.text).toContain(title);
  }));

  test("finds co-creation meetings by their titles", () => inApp(async (app) => {
    const ada = await app.member();
    for (const title of ["Co-Creation Meeting: food", "Weekly cocreation call", "Recreation hour"]) await app.session({ title });
    expect(titles((await home(app, ada)).meetings).sort()).toEqual(["Co-Creation Meeting: food", "Weekly cocreation call"]);
  }));

  test("sends suggestions for a co-creation meeting to the admins, with the member's name", () => inApp(async (app) => {
    const [ada, boss] = [await app.member({ first: "Ada" }), await app.admin({ first: "Boss" })];
    const send = async (body: string) => (await app.as(ada).post("/members/co-creation", { body })).json();
    expect(await send("  ")).toMatchObject({ ok: false });
    expect(await send("x".repeat(5001))).toMatchObject({ ok: false });
    expect(await send("More dancing\nand soup")).toEqual({ ok: true });
    const page = await app.as(boss).get("/admin/co-creation");
    expect(page.text).toContain("More dancing");
    expect(page.text).toContain("Ada Example");
    const labels = ["Forms", "Co-Creation Requests", "Incident reports", "Reported posts"].map((label) => page.html.indexOf(`>${label}<`));
    expect(labels.every((at, i) => at > 0 && (i === 0 || at > labels[i - 1]!))).toBe(true);
    // Checked off once talked about, and back again.
    const [{ id }] = await app.db<[{ id: string }]>`select id from public.co_creation_submissions where profile_id = ${ada.id}`;
    const check = (as: typeof ada, discussed: string) => app.as(as).post("/admin/co-creation", { id, discussed });
    expect(page.text).toContain("To bring up (1)");
    await check(ada, "yes");
    expect((await app.as(boss).get("/admin/co-creation")).text).toContain("To bring up (1)");
    await check(boss, "yes");
    const after = (await app.as(boss).get("/admin/co-creation")).text;
    for (const text of ["Every suggestion has been talked about.", "Talked about (1)", "Checked off by Boss"]) expect(after).toContain(text);
    await check(boss, "no");
    expect((await app.as(boss).get("/admin/co-creation")).text).not.toContain("Checked off");
    // The suggestion outlives the account.
    await app.db`update public.co_creation_submissions set profile_id = null`;
    expect((await app.as(boss).get("/admin/co-creation")).text).toContain("Someone whose account was deleted");
  }));

  test("points to Liminal Calendar once Limicon has ended", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await app.as(ada).get("/members")).text).not.toContain("has ended");
    const { id } = await app.edition();
    await app.db`update public.editions set starts_at = now() - interval '9 days', ends_at = now() - interval '1 day' where id = ${id}`;
    const page = await app.as(ada).get("/members");
    expect(page.text).toContain("For year-round events, visit Liminal Calendar");
    expect(page.text).toContain("Limicon has ended, so the schedule and hosting are closed.");
  }));

  test("says which form is closed when its address sent the member here, and nothing for an unknown one", () => inApp(async (app) => {
    const ada = await app.member();
    expect((await home(app, ada, "?closed=incident")).closedTitle).toBe("Incident Report");
    expect((await home(app, ada, "?closed=nonsense")).closedTitle).toBeNull();
  }));
});

test("home asks for a profile on every visit until there's a bio, and nothing else is needed", () => inApp(async (app) => {
  const ada = await app.member();
  const asks = async () => (await app.as(ada).get("/members")).text.includes("Create your profile");
  await app.as(ada).post("/members/profile", { firstName: "Ada", headline: "Counting" });
  expect([await asks(), await asks()]).toEqual([true, true]);
  await app.as(ada).post("/members/profile", { firstName: "Ada", bio: "I count." });
  expect(await asks()).toBe(false);
}));

test("the dashboard keeps the member's widgets in order, dropping any it doesn't know", () => inApp(async (app) => {
  const [ada, grace] = [await app.member(), await app.member()];
  const usual = (await home(app, grace)).order;
  const saved = await app.as(ada).post("/members/dashboard", { widget: ["shape", "now", "shape", "weather"] });
  expect(saved.json()).toEqual({ ok: true, widgets: ["shape", "now"] });
  expect((await home(app, ada)).order).toEqual(["shape", "now"]);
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
