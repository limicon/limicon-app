import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

const DAY = 24 * 3600_000;
const NOW = Date.now();
const dateIn = (days: number) => new Date(NOW + days * DAY).toISOString().slice(0, 10);

/** Someone with an account and a Liminal role, but no Limicon ticket. */
async function liminal(app: TestApp, role: "host" | "manager" | null, first = "Lee") {
  const who = await app.person({ first });
  await app.db`update public.profiles set liminal_role = ${role} where id = ${who.id}`;
  return who;
}
const deactivate = (app: TestApp, who: Person) => app.db`update public.profiles set deactivated_at = now() where id = ${who.id}`;
/** A year-round event that belongs to no Limicon. */
const liminalEvent = (app: TestApp, options: Parameters<TestApp["session"]>[0] = {}) =>
  app.session({ types: [], yearRound: true, editionId: null, ...options });

const FORM = { title: "Tea circle", description: "Bring a cup", date: dateIn(10), start: "15:00", lengthMinutes: 60, timeZone: "UTC", meetingLink: "https://meet.example.org/tea" };

describe("an event's page", () => {
  test("shows the meeting link only to people going, and lets guests look", () => inApp(async (app) => {
    const host = await liminal(app, "host", "Hana");
    const id = await liminalEvent(app, { host, title: "Tea circle", meetingLink: "https://meet.example.org/secret" });
    const ada = await liminal(app, null);
    const path = `/liminal/events/${id}`;
    const guest = await app.visitor.get(path);
    expect(guest.text).toContain("Tea circle");
    expect(guest.text).toContain("Sign in to RSVP");
    expect((await app.visitor.post(path)).status).toBe(401);

    const before = await app.as(ada).get(path);
    for (const page of [guest, before]) expect(page.html).not.toContain("meet.example.org/secret");
    expect((await app.as(ada).post(path)).actionData).toEqual({ outcome: "registered" });
    expect((await app.as(ada).get(path)).html).toContain("meet.example.org/secret");
    expect((await app.as(host).get(path)).html).toContain("meet.example.org/secret");

    expect((await app.as(ada).post(path, { intent: "cancel" })).actionData).toEqual({ outcome: "cancelled" });
    expect((await app.as(ada).get(path)).html).not.toContain("meet.example.org/secret");
  }));

  test("during Limicon takes RSVPs only from its ticket holders", () => inApp(async (app) => {
    const id = await app.session({ yearRound: true });
    const [account, member] = [await liminal(app, null), await app.member()];
    const path = `/liminal/events/${id}`;
    expect((await app.as(account).get(path)).text).toContain("it's for Limicon ticket holders");
    expect((await app.as(account).post(path)).status).toBe(403);
    expect((await app.as(member).post(path)).actionData).toEqual({ outcome: "registered" });
    expect(await app.db`select profile_id as id from public.session_rsvps where session_id = ${id}`).toEqual([{ id: member.id }]);
  }));

  test("takes no RSVP from a deactivated account, for a full event or for one that's over", () => inApp(async (app) => {
    const [former, ada, grace] = [await liminal(app, null), await liminal(app, null), await liminal(app, null)];
    await deactivate(app, former);
    const id = await liminalEvent(app);
    await app.db`update public.sessions set max_participants = 1 where id = ${id}`;
    const path = `/liminal/events/${id}`;
    expect((await app.as(former).post(path)).status).toBe(403);
    expect((await app.as(former).get(path)).text).toContain("Your account can't RSVP right now");
    await app.as(ada).post(path);
    const full = await app.as(grace).post(path);
    expect(full.actionData).toEqual({ outcome: "full" });
    expect(full.text).toContain("This event is full");

    const over = await liminalEvent(app, { startsAt: new Date(Date.now() - DAY) });
    expect((await app.as(ada).get(`/liminal/events/${over}`)).text).toContain("This event has finished");
    expect((await app.as(ada).post(`/liminal/events/${over}`)).status).toBe(404);
  }));

  test("isn't there for a draft, a session that's only Limicon's, or a made-up id", () => inApp(async (app) => {
    const host = await liminal(app, "host");
    const hidden = [await liminalEvent(app, { host, published: false }), await app.session({ host }), "nope", crypto.randomUUID()];
    for (const id of hidden) {
      expect((await app.as(host).get(`/liminal/events/${id}`)).status, id).toBe(404);
      expect((await app.as(host).post(`/liminal/events/${id}`)).status, id).toBe(404);
    }
  }));
});

describe("the calendar", () => {
  test("lists coming events to anyone, finds them by word or host, and keeps past ones apart", () => inApp(async (app) => {
    const word = `w${crypto.randomUUID().slice(0, 8)}`;
    const host = await liminal(app, "host", `Host${word}`);
    await liminalEvent(app, { host, title: `Coming ${word}` });
    await liminalEvent(app, { title: `Gone ${word}`, startsAt: new Date(Date.now() - 2 * DAY) });
    await liminalEvent(app, { title: `Draft ${word}`, published: false });
    const titles = async (query: string) =>
      (await app.visitor.get(`/liminal?${query}`)).data("routes/liminal/calendar").events.map((e: { title: string }) => e.title.split(" ")[0]);
    expect(await titles(`q=${word}`)).toEqual(["Coming"]);
    expect(await titles(`q=Host${word}`)).toEqual(["Coming"]);
    expect(await titles(`q=${word}&when=past`)).toEqual(["Gone"]);
    // What someone types is matched as it is, not as a pattern.
    expect(await titles(`q=${word.slice(0, -1)}_`)).toEqual([]);
  }));
});

describe("hosting", () => {
  test("is for hosts, managers and Limicon admins: others can't add an event, and guests come back after signing in", () => inApp(async (app) => {
    expect((await app.visitor.get("/liminal/host/new")).location).toBe("/liminal/sign-in?next=%2Fliminal%2Fhost%2Fnew");
    expect((await app.visitor.post("/liminal/host/new", FORM)).location).toBe("/liminal/sign-in?next=%2Fliminal%2Fhost%2Fnew");
    const former = await liminal(app, "host");
    await deactivate(app, former);
    for (const who of [await liminal(app, null), await app.member(), former]) {
      expect((await app.as(who).post("/liminal/host/new", FORM)).location).toBe("/liminal/host");
      expect(await app.db`select 1 from public.session_hosts where profile_id = ${who.id}`).toHaveLength(0);
    }
    for (const who of [await liminal(app, "manager"), await app.admin()]) {
      expect((await app.as(who).get("/liminal/host/new")).status).toBe(200);
    }
  }));

  test("publishes a new event on Liminal Calendar only, with its later dates and co-host", () => inApp(async (app) => {
    const [host, friend] = [await liminal(app, "host"), await liminal(app, null, "Fay")];
    const posted = await app.as(host).post("/liminal/host/new", {
      ...FORM, repeat: "weekly", repeatUntil: dateIn(25), coHosts: JSON.stringify({ id: friend.id, name: "Fay" }),
      // Limicon's own fields don't count here.
      sessionTypes: "dialog", published: "no",
    });
    expect(posted.location).toMatch(/^\/liminal\/host\/[0-9a-f-]{36}\?saved=1&added=1&repeats=2/);
    const saved = await app.db`
      select s.published, s.year_round as "yearRound", s.edition_id as edition, s.session_types as types
      from public.sessions s join public.session_hosts h on h.session_id = s.id where h.profile_id = ${host.id} and h.role = 'host'
    `;
    expect([...saved]).toEqual(Array(3).fill({ published: true, yearRound: true, edition: null, types: [] }));
    expect(await app.db`select 1 from public.session_hosts where profile_id = ${friend.id} and role = 'co-host'`).toHaveLength(3);
    expect((await app.as(host).get(posted.location!)).text).toContain("Published, with 2 more dates.");
  }));

  test("asks again for what's missing or in the past, and saves nothing", () => inApp(async (app) => {
    const host = await liminal(app, "host");
    for (const [change, field] of [[{ title: "" }, "title"], [{ date: dateIn(-2) }, "date"], [{ timeZone: "Mars/Base" }, "timeZone"], [{ meetingLink: "javascript:alert(1)" }, "meetingLink"]] as const) {
      const page = await app.as(host).post("/liminal/host/new", { ...FORM, ...change });
      expect([page.status, Object.keys(page.actionData.errors)], field).toEqual([400, [field]]);
      expect(page.html).toContain("Bring a cup");
    }
    expect(await app.db`select 1 from public.session_hosts where profile_id = ${host.id}`).toHaveLength(0);
  }));

  test("takes out co-hosts whose accounts aren't active, and asks before saving", () => inApp(async (app) => {
    const [host, former] = [await liminal(app, "host"), await liminal(app, null, "Gone")];
    await deactivate(app, former);
    const id = await liminalEvent(app, { host });
    for (const path of ["/liminal/host/new", `/liminal/host/${id}`]) {
      const page = await app.as(host).post(path, { ...FORM, coHosts: JSON.stringify({ id: former.id, name: "Gone" }) });
      expect([page.status, page.actionData.errors.coHosts, page.actionData.input.coHosts], path).toEqual([400, expect.stringContaining("aren't active"), []]);
    }
    expect(await app.db`select title from public.sessions where id = ${id}`).toEqual([{ title: "A session" }]);
  }));
});

describe("editing an event", () => {
  test("is for its hosts and Limicon admins, not other hosts, managers or a host who has stopped being one", () => inApp(async (app) => {
    const [host, other, manager, former] = [await liminal(app, "host"), await liminal(app, "host"), await liminal(app, "manager"), await liminal(app, null)];
    const id = await liminalEvent(app, { host, coHosts: [former] });
    const path = `/liminal/host/${id}`;
    for (const who of [other, manager, former]) {
      expect((await app.as(who).get(path)).status).toBe(404);
      for (const intent of ["delete", "endSeries", ""]) expect((await app.as(who).post(path, { ...FORM, intent })).status).toBe(404);
    }
    expect(await app.db`select title from public.sessions where id = ${id}`).toEqual([{ title: "A session" }]);
    for (const [who, title] of [[host, "By its host"], [await app.admin(), "By an admin"]] as const) {
      expect((await app.as(who).post(path, { ...FORM, title })).location).toBe(`${path}?saved=1`);
      expect(await app.db`select title from public.sessions where id = ${id}`).toEqual([{ title }]);
    }
  }));

  test("can't reach a session that's only Limicon's", () => inApp(async (app) => {
    const host = await liminal(app, "host");
    const id = await app.session({ host });
    expect((await app.as(host).post(`/liminal/host/${id}`, { intent: "delete" })).status).toBe(404);
    expect(await app.db`select 1 from public.sessions where id = ${id}`).toHaveLength(1);
  }));

  test("stops for its hosts once it's over; a Limicon admin still can", () => inApp(async (app) => {
    const host = await liminal(app, "host");
    const id = await liminalEvent(app, { host, startsAt: new Date(Date.now() - DAY) });
    const path = `/liminal/host/${id}`;
    expect((await app.as(host).get(path)).location).toBe(`/liminal/events/${id}`);
    expect((await app.as(host).post(path, { intent: "delete" })).status).toBe(403);
    expect((await app.as(await app.admin()).post(path, { intent: "delete" })).location).toBe("/liminal/host?deleted=1");
    expect(await app.db`select 1 from public.sessions where id = ${id}`).toHaveLength(0);
  }));

  test("keeps a Limicon session's own types, recording and place on its schedule", () => inApp(async (app) => {
    const host = await liminal(app, "host");
    const { year } = await app.edition();
    const id = await app.session({ host, types: ["dialog"], yearRound: true, startsAt: `${year}-03-21T15:00:00Z` });
    await app.db`update public.sessions set privacy = 'members', intention = 'To listen' where id = ${id}`;
    const saved = await app.as(host).post(`/liminal/host/${id}`, { ...FORM, date: `${year}-03-22`, sessionTypes: "ritual", recorded: "no", intention: "Changed" });
    expect(saved.location).toMatch(/saved=1/);
    const [row] = await app.db`
      select title, session_types as types, privacy as recording, intention, edition_id is not null as "onLimicon" from public.sessions where id = ${id}
    `;
    expect(row).toEqual({ title: "Tea circle", types: ["dialog"], recording: "members", intention: "To listen", onLimicon: true });
  }));

  test("carries to later dates when asked, and ending the series removes those after the last", () => inApp(async (app) => {
    const host = await liminal(app, "host");
    const made = await app.as(host).post("/liminal/host/new", { ...FORM, repeat: "weekly", repeatUntil: dateIn(31) });
    const path = made.location!.split("?")[0]!;
    const dates = async () => [...(await app.db`
      select s.title, to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as at from public.sessions s
      join public.session_hosts h on h.session_id = s.id where h.profile_id = ${host.id} order by s.starts_at
    `)].map((r) => `${r.title} ${r.at}`);
    expect(await dates()).toHaveLength(4);

    const changed = await app.as(host).post(path, { ...FORM, title: "Moved", date: dateIn(11), start: "16:00", applyToLater: true });
    expect(changed.location).toBe(`${path}?saved=1&later=3`);
    expect(await dates()).toEqual([11, 18, 25, 32].map((days) => `Moved ${dateIn(days)} 16:00`));

    expect((await app.as(host).post(path, { intent: "endSeries", lastDate: dateIn(18) })).location).toBe(`${path}?ended=2`);
    expect(await dates()).toHaveLength(2);
    // Ending before this date removes it too, so there's no page to go back to.
    expect((await app.as(host).post(path, { intent: "endSeries", lastDate: dateIn(1) })).location).toBe("/liminal/host?deleted=1");
    expect(await dates()).toEqual([]);
  }));
});

describe("a role other than Admin, such as Bookkeeper", () => {
  test("gives nothing on Liminal Calendar", () => inApp(async (app) => {
    const book = await app.helper(["orders"]);
    const host = await liminal(app, "host");
    const id = await liminalEvent(app, { host });
    expect((await app.as(book).get("/liminal/members")).status).toBe(403);
    expect((await app.as(book).post("/liminal/members", { profileId: book.id, role: "manager" })).status).toBe(403);
    for (const page of [await app.as(book).get(`/liminal/host/${id}`), await app.as(book).post(`/liminal/host/${id}`, { intent: "delete" })]) expect([403, 404]).toContain(page.status);
    expect(await app.db`select 1 from public.sessions where id = ${id}`).toHaveLength(1);
    expect(await app.db`select liminal_role as role from public.profiles where id = ${book.id}`).toEqual([{ role: null }]);
  }));
});

describe("someone who co-hosts only some dates of a series", () => {
  test("changes those dates, and can't end the series", () => inApp(async (app) => {
    const [owner, guest, other] = [await liminal(app, "host", "Owen"), await liminal(app, "host", "Gia"), await liminal(app, "host", "Olu")];
    const series = crypto.randomUUID();
    const make = async (days: number, coHosts: Person[]) => {
      const id = await liminalEvent(app, { host: owner, coHosts, title: "Circle", startsAt: `${dateIn(days)}T15:00:00Z` });
      await app.db`update public.sessions set series_id = ${series} where id = ${id}`;
      return id;
    };
    const [first, second, third] = [await make(10, [guest]), await make(17, [other]), await make(24, [guest, other])];
    const dates = async () => (await app.db`
      select s.title, s.meeting_link as link, array(select h.profile_id::text from public.session_hosts h where h.session_id = s.id and h.role = 'co-host') as "coHosts"
      from public.sessions s where s.series_id = ${series} order by s.starts_at`).map((r) => ({ ...r }));
    const page = await app.as(guest).get(`/liminal/host/${first}`);
    expect(page.data()).toMatchObject({ laterDates: 1, canEndSeries: false });
    expect(page.text).not.toContain("End this series");

    const saved = await app.as(guest).post(`/liminal/host/${first}`, { ...FORM, title: "Mine now", applyToLater: true, coHosts: JSON.stringify({ id: guest.id, name: "Gia" }) });
    expect(saved.location).toContain("later=1");
    const mine = { title: "Mine now", link: FORM.meetingLink, coHosts: [guest.id] };
    expect(await dates()).toEqual([mine, { title: "Circle", link: "https://meet.example.org/room", coHosts: [other.id] }, mine]);

    expect((await app.as(guest).post(`/liminal/host/${first}`, { intent: "endSeries", lastDate: dateIn(11) })).status).toBe(403);
    expect(await dates()).toHaveLength(3);
    expect((await app.as(owner).get(`/liminal/host/${second}`)).data()).toMatchObject({ canEndSeries: true });
    expect((await app.as(owner).post(`/liminal/host/${first}`, { intent: "endSeries", lastDate: dateIn(11) })).location).toContain("ended=2");
    expect(third).toBeTruthy();
  }));
});

describe("finding people", () => {
  test("is for hosts and managers, and hides addresses", () => inApp(async (app) => {
    const name = `Zed${crypto.randomUUID().slice(0, 8)}`;
    const zed = await app.person({ first: name });
    const gone = await app.person({ first: name });
    await deactivate(app, gone);
    const search = async (who: Person | null, q: string) => app.as(who).get(`/liminal/host/people?q=${encodeURIComponent(q)}`);
    expect((await search(null, name)).location).toContain("/liminal/sign-in");
    expect((await search(await app.member(), name)).status).toBe(403);
    const found = await search(await liminal(app, "host"), name);
    expect(found.json().people.map((p: { id: string }) => p.id)).toEqual([zed.id]);
    expect(found.html).not.toContain(zed.email);
    expect(found.headers.get("Cache-Control")).toBe("no-store");
    expect((await search(await liminal(app, "manager"), "")).json()).toEqual({ people: [] });
  }));
});

describe("View members", () => {
  const setRole = (app: TestApp, who: Person, target: string, role: string) => app.as(who).post("/liminal/members?q=le&sort=newest", { profileId: target, role, name: "Lee" });
  const roleOf = async (app: TestApp, who: Person) => (await app.db`select liminal_role as role from public.profiles where id = ${who.id}`)[0]!.role;

  test("opens only to managers and Limicon admins", () => inApp(async (app) => {
    const target = await liminal(app, null);
    for (const who of [await liminal(app, "host"), await app.member()]) {
      expect((await app.as(who).get("/liminal/members")).status).toBe(403);
      expect((await setRole(app, who, target.id, "host")).status).toBe(403);
    }
    expect(await roleOf(app, target)).toBeNull();
    const word = `Q${crypto.randomUUID().slice(0, 8)}`;
    const found = await liminal(app, "host", word);
    const page = await app.as(await liminal(app, "manager")).get(`/liminal/members?q=${word}&role=host`);
    expect(page.data("routes/liminal/members").members).toMatchObject([{ id: found.id, email: found.email, role: "host" }]);
  }));

  test("a manager makes and unmakes hosts, but can't make a manager, touch one or promote themselves", () => inApp(async (app) => {
    const [manager, other, lee] = [await liminal(app, "manager"), await liminal(app, "manager"), await liminal(app, null)];
    const made = await setRole(app, manager, lee.id, "host");
    // Back to the same search and sort.
    expect(made.location).toMatch(/^\/liminal\/members\?q=le&sort=newest&role=all&changed=/);
    expect((await app.as(manager).get(made.location!)).text).toContain("Lee's role is now Host.");
    expect(await roleOf(app, lee)).toBe("host");
    for (const [target, role] of [[lee, "manager"], [other, "host"], [other, "member"]] as const) {
      expect((await setRole(app, manager, target.id, role)).status).toBe(403);
    }
    expect([await roleOf(app, lee), await roleOf(app, other)]).toEqual(["host", "manager"]);
    await setRole(app, manager, lee.id, "member");
    expect(await roleOf(app, lee)).toBeNull();
    await setRole(app, await app.admin(), lee.id, "manager");
    expect(await roleOf(app, lee)).toBe("manager");
    for (const id of ["nope", crypto.randomUUID()]) expect((await setRole(app, manager, id, "host")).status).toBe(404);
  }));
});

test("Liminal's menu points to registration only while Limicon is in session", () => inApp(async (app) => {
  const { id } = await app.edition();
  expect((await app.visitor.get("/liminal/about")).data("routes/liminal/layout").limicon).toBeNull();
  await app.db`update public.editions set starts_on = (now() at time zone 'UTC')::date - 1, ends_on = (now() at time zone 'UTC')::date + 1 where id = ${id}`;
  expect((await app.visitor.get("/liminal/about")).html).toContain('href="http://localhost:5173/tickets"');
}));
