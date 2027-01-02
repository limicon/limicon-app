import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

/** Turns the Host a Session form on or off for the current Limicon. */
async function openForm(app: TestApp, open = true) {
  await app.db`update public.editions set host_form_open = ${open} where id = ${(await app.edition()).id}`;
}
/** Opens the form and accepts the guidelines, so this member can host. */
async function accept(app: TestApp, who: Person) {
  await openForm(app);
  return app.as(who).post("/members/host");
}
const asCoHost = (who: Person) => JSON.stringify({ id: who.id, name: who.name });

/** A complete Host a Session form for noon UTC on the current Limicon's second day. */
async function complete(app: TestApp, changes: Record<string, string | string[] | boolean> = {}) {
  const { year } = await app.edition();
  return {
    intent: "publish", title: "Listening circle", sessionTypes: ["dialog"], date: `${year}-03-21`, start: "12:00", lengthMinutes: "60",
    timeZone: "UTC", meetingLink: "https://meet.example.org/circle", recorded: "no", ...changes,
  };
}

const saved = async (app: TestApp, id: string) =>
  (await app.db<{ title: string; published: boolean; startsAt: Date | null; editionId: string | null; privacy: string }[]>`
    select title, published, starts_at as "startsAt", edition_id as "editionId", privacy from public.sessions where id = ${id}`)[0];
const idIn = (location: string | null) => /^\/members\/host\/([0-9a-f-]{36})\?/.exec(location ?? "")?.[1] ?? `no session in ${location}`;
const rowsOf = async (app: TestApp, who: Person) =>
  app.db<{ id: string; title: string; startsAt: Date }[]>`select id, title, starts_at as "startsAt" from public.sessions where created_by = ${who.id} order by starts_at`;

describe("opening Host a Session", () => {
  test("asks for the guidelines first, and opens the form once they're accepted", () => inApp(async (app) => {
    const ada = await app.member();
    await openForm(app);
    expect((await app.as(ada).get("/members/host/new")).location).toBe("/members/host");
    expect((await app.as(ada).post("/members/host/new", await complete(app))).location).toBe("/members/host");
    expect(await rowsOf(app, ada)).toEqual([]);
    expect((await app.as(ada).get("/members/host")).text).toContain("I've read the guidelines and accept them");

    expect((await accept(app, ada)).location).toBe("/members/host/new");
    expect((await app.as(ada).get("/members/host/new")).status).toBe(200);
    expect((await app.as(ada).get("/members/host")).text).toContain("You haven't created a session yet.");
  }));

  test("while the form is off, members can't accept or create, and admins still can", () => inApp(async (app) => {
    const [ada, admin] = [await app.member(), await app.admin()];
    await accept(app, ada);
    await openForm(app, false);
    expect((await app.as(ada).post("/members/host/new", await complete(app))).location).toBe("/members/host");
    expect(await rowsOf(app, ada)).toEqual([]);

    const bo = await app.member();
    expect((await app.as(bo).post("/members/host")).location).toBe("/members/host");
    expect((await app.db`select 1 from public.host_guideline_acceptances where profile_id = ${bo.id}`).length).toBe(0);
    expect((await app.as(bo).get("/members/host")).text).not.toContain("accept them");

    await app.as(admin).post("/members/host");
    expect((await app.as(admin).post("/members/host/new", await complete(app))).location).toContain("saved=published");
  }));

  test("a host's list names their role and each session's state, and an ended one opens its public page", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    await accept(app, ada);
    const over = await app.session({ host: ada, title: "Over now", startsAt: new Date(Date.now() - 3 * 3600_000) });
    const draft = await app.session({ host: grace, coHosts: [ada], title: "Shared draft", published: false });
    await app.session({ host: grace, title: "Not Ada's" });
    const page = await app.as(ada).get("/members/host");
    expect(page.data("routes/members/host").sessions).toMatchObject([
      { title: "Over now", ended: true, role: "host" },
      { title: "Shared draft", ended: false, role: "co-host", published: false },
    ]);
    expect(page.html).toContain(`href="/members/schedule/${over}"`);
    expect(page.html).toContain(`href="/members/host/${draft}"`);
    expect(page.text).toContain("Finished");
  }));
});

describe("duplicating an ended session", () => {
  test("opens a new form with everything but the date, and saves a session of its own", () => inApp(async (app) => {
    const [ada, grace, bo] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" }), await app.member()];
    for (const who of [ada, grace, bo]) await accept(app, who);
    const id = idIn((await app.as(ada).post("/members/host/new", await complete(app, {
      intention: "To be heard", timeZone: "Europe/Paris", lengthMinutes: "75", coHosts: [asCoHost(grace)],
    }))).location);
    await app.db`update public.sessions set starts_at = now() - interval '3 hours', ends_at = now() - interval '105 minutes' where id = ${id}`;
    const link = `/members/host/new?from=${id}`;
    for (const path of ["/members/host", `/members/schedule/${id}`, "/members/schedule?view=hosting&when=past"]) expect((await app.as(ada).get(path)).html, path).toContain(`href="${link}"`);

    const page = await app.as(ada).get(link);
    expect(page.text).toContain("This is a copy of “Listening circle”.");
    expect(page.data("routes/members/host-new").original.input).toMatchObject({
      title: "Listening circle", intention: "To be heard", sessionTypes: ["dialog"], date: "", lengthMinutes: "75", timeZone: "Europe/Paris",
      meetingLink: "https://meet.example.org/circle", recorded: "no", repeat: "", coHosts: [{ id: grace.id }],
    });
    // A co-host's copy is theirs to host, with the first host beside them.
    expect((await app.as(grace).get(link)).data("routes/members/host-new").original.input.coHosts).toMatchObject([{ id: ada.id }]);
    // Nobody else can copy it, or sees the button.
    expect((await app.as(bo).get(link)).status).toBe(404);
    expect((await app.as(bo).get(`/members/schedule/${id}`)).html).not.toContain(link);

    const copy = idIn((await app.as(ada).post(link, await complete(app))).location);
    expect(copy).not.toBe(id);
    expect(await rowsOf(app, ada)).toHaveLength(2);
    await openForm(app, false);
    expect((await app.as(ada).get("/members/host")).html).not.toContain(link);
  }));
});

describe("saving a new session", () => {
  test("publishing puts it on this Limicon's calendar with the member as host", () => inApp(async (app) => {
    const ada = await app.member({ first: "Ada" });
    await accept(app, ada);
    const page = await app.as(ada).post("/members/host/new", await complete(app));
    expect(page.location).toMatch(/\?saved=published$/);
    const id = idIn(page.location);
    const { id: editionId, year } = await app.edition();
    expect(await saved(app, id)).toEqual({
      title: "Listening circle", published: true, startsAt: new Date(`${year}-03-21T12:00:00Z`), editionId: String(editionId), privacy: "private",
    });
    expect([...await app.db`select profile_id, role from public.session_hosts where session_id = ${id}`]).toEqual([{ profile_id: ada.id, role: "host" }]);
    expect((await app.as(ada).get(page.location!)).text).toContain("Saved, and on the calendar.");
  }));

  test("a draft needs only a title, and nobody but its hosts and admins can open it", () => inApp(async (app) => {
    const [ada, grace, admin] = [await app.member(), await app.member(), await app.admin()];
    await accept(app, ada);
    const page = await app.as(ada).post("/members/host/new", { intent: "draft", title: "An idea", timeZone: "UTC" });
    expect(page.location).toMatch(/\?saved=draft$/);
    const id = idIn(page.location);
    expect(await saved(app, id)).toMatchObject({ published: false, startsAt: null });
    const open = async (who: Person) => [(await app.as(who).get(`/members/host/${id}`)).status, (await app.as(who).get(`/members/schedule/${id}`)).status];
    expect([await open(ada), await open(grace), await open(admin)]).toEqual([[200, 404], [404, 404], [200, 404]]);
  }));

  test("a draft published from the schedule goes on the calendar exactly as it was saved", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    await accept(app, ada);
    const { year } = await app.edition();
    const page = await app.as(ada).post("/members/host/new", await complete(app, {
      intent: "draft", description: "Bring <water>\nand a mat", intention: "Rest", imageKey: `${crypto.randomUUID()}.png`, sessionTypes: ["practice", "in_person"],
      experience: [], start: "23:45", lengthMinutes: "95", timeZone: "Asia/Kolkata", city: "Pune", venueNote: "Back door", recorded: "yes", recordingAudience: "participants",
      aiAllowed: "yes", aiPermissions: ["transcription"], yearRound: true, coHosts: [asCoHost(grace)],
    }));
    const id = idIn(page.location);
    const whole = async () => {
      const [row] = await app.db`
        select s.*, array(select profile_id || role from public.session_hosts where session_id = s.id order by 1) as hosts from public.sessions s where id = ${id}`;
      const { published, updated_at: _, ...rest } = row!;
      return { published, rest };
    };
    const before = await whole();
    expect(before).toMatchObject({ published: false, rest: { city: "Pune", starts_at: new Date(`${year}-03-21T18:15:00Z`) } });
    expect((await app.as(ada).post("/members/schedule", { intent: "publish", sessionId: id })).location).toContain(`published=${id}`);
    expect(await whole()).toEqual({ published: true, rest: before.rest });
  }));

  test("an incomplete form is refused with what was typed and what to fix, and saves nothing", () => inApp(async (app) => {
    const ada = await app.member();
    await accept(app, ada);
    const page = await app.as(ada).post("/members/host/new", await complete(app, { sessionTypes: ["in_person"], date: "", recorded: "", description: "Kept <words>" }));
    expect(page.status).toBe(400);
    expect(Object.keys(page.actionData.errors).sort()).toEqual(["date", "recorded", "sessionTypes"]);
    expect(page.actionData.input).toMatchObject({ title: "Listening circle", description: "Kept <words>" });
    expect(await rowsOf(app, ada)).toEqual([]);
  }));

  test.each([
    ["a day that isn't in the calendar", { date: "YEAR-13-45", yearRound: true }, "date"],
    ["a day its month doesn't have", { date: "YEAR-04-31", yearRound: true }, "date"],
    ["a time past midnight", { start: "25:00" }, "start"],
    ["an extra date that isn't one", { repeat: "custom", extraDates: ["YEAR-99-99"], extraStarts: ["12:00"] }, "extraDates"],
    ["an extra time that isn't one", { repeat: "custom", extraDates: ["YEAR-03-22"], extraStarts: ["29:00"] }, "extraDates"],
    ["a last date that isn't one", { repeat: "weekly", yearRound: true, repeatUntil: "YEAR-13-45" }, "repeatUntil"],
  ])("%s is a problem to fix, not a failure", (_, changes, field) => inApp(async (app) => {
    const ada = await app.member();
    await accept(app, ada);
    const { year } = await app.edition();
    const dated = JSON.parse(JSON.stringify(changes).replaceAll("YEAR", String(year)));
    const page = await app.as(ada).post("/members/host/new", await complete(app, dated));
    expect(page.status).toBe(400);
    expect(Object.keys(page.actionData.errors)).toEqual([field]);
    expect(await rowsOf(app, ada)).toEqual([]);
  }));

  test("a saved session can be made to repeat once, by a co-host too, and its dates keep its host", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    await accept(app, ada);
    const id = idIn((await app.as(ada).post("/members/host/new", await complete(app, { coHosts: [asCoHost(grace)] }))).location);
    expect((await app.as(grace).get(`/members/host/${id}`)).text).toContain("Does this session repeat?");

    const { year } = await app.edition();
    const again = await complete(app, { repeat: "custom", extraDates: [`${year}-03-23`, `${year}-03-24`], extraStarts: ["12:00", "12:00"], sameDetails: true, coHosts: [asCoHost(grace)] });
    const page = await app.as(grace).post(`/members/host/${id}`, again);
    expect(page.location).toBe(`/members/host/${id}?saved=published&repeats=2`);
    const dates = await rowsOf(app, ada);
    expect(dates.map((d) => d.startsAt.toISOString().slice(5, 10))).toEqual(["03-21", "03-23", "03-24"]);
    for (const date of dates) {
      const hosts = await app.db`select profile_id, role from public.session_hosts where session_id = ${date.id} order by role desc`;
      expect(hosts.map((h) => [h.profile_id, h.role])).toEqual([[ada.id, "host"], [grace.id, "co-host"]]);
    }

    // With other dates, it isn't asked again, and a form that still says so adds none.
    expect((await app.as(ada).get(`/members/host/${id}`)).text).not.toContain("Does this session repeat?");
    expect((await app.as(ada).post(`/members/host/${id}`, again)).location).toBe(`/members/host/${id}?saved=published`);
    expect(await rowsOf(app, ada)).toHaveLength(3);
  }));

  test("a repeating session makes one for each date, all with the co-hosts, and says how many", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    await accept(app, ada);
    const { year } = await app.edition();
    const page = await app.as(ada).post("/members/host/new", await complete(app, {
      repeat: "custom", extraDates: [`${year}-03-24`, `${year}-03-23`], extraStarts: ["15:00", "09:30"], sameDetails: true, coHosts: [asCoHost(grace)],
    }));
    expect(new URLSearchParams(page.location!.split("?")[1])).toEqual(new URLSearchParams({ saved: "published", repeats: "2" }));
    const made = await rowsOf(app, ada);
    expect(made.map((row) => row.startsAt.toISOString())).toEqual([`${year}-03-21T12:00:00.000Z`, `${year}-03-23T09:30:00.000Z`, `${year}-03-24T15:00:00.000Z`]);
    expect((await app.db`select 1 from public.session_hosts where profile_id = ${grace.id} and role = 'co-host'`).length).toBe(3);
    const shown = await app.as(ada).get(page.location!);
    expect(shown.text).toContain("We also made 2 sessions for the other dates");
    expect(shown.data("routes/members/host-edit").otherDates.map((date: { id: string }) => date.id)).toEqual([made[1]!.id, made[2]!.id]);
  }));

  test("an http meeting link is saved, with a warning on the next page", () => inApp(async (app) => {
    const ada = await app.member();
    await accept(app, ada);
    const page = await app.as(ada).post("/members/host/new", await complete(app, { meetingLink: "http://meet.example.org/a" }));
    expect((await app.as(ada).get(page.location!)).text).toContain("it isn't secure");
  }));

  test("questions admins added or made required are needed to publish, but not to save a draft", () => inApp(async (app) => {
    const ada = await app.member();
    await accept(app, ada);
    const additions = {
      hidden: [], required: { "photo.label": true },
      slots: { about: { questions: [{ id: "bring1", kind: "short", label: "What should people bring?", help: "", required: true, options: [] }], sections: [] } },
    };
    await app.db`
      insert into public.member_forms (id, additions) values ('host-session', ${app.db.json(additions)})
      on conflict (id) do update set additions = excluded.additions`;
    const refused = await app.as(ada).post("/members/host/new", await complete(app));
    expect(refused.actionData).toMatchObject({ errors: { imageKey: "Add a photo." }, addedErrors: { "added.bring1": "Answer this question." } });
    const drafted = await app.as(ada).post("/members/host/new", await complete(app, { intent: "draft" }));
    const id = idIn(drafted.location);

    const fromList = await app.as(ada).post("/members/schedule?view=hosting", { intent: "publish", sessionId: id });
    expect(fromList.actionData.problems).toEqual(["Some questions need an answer to publish. Open Edit to answer them."]);
    const answered = await complete(app, { "added.bring1": "A blanket", imageKey: `${crypto.randomUUID()}.png` });
    expect((await app.as(ada).post(`/members/host/${id}`, answered)).location).toContain("saved=published");
    const [row] = await app.db`select added_answers from public.sessions where id = ${id}`;
    expect(row!.added_answers).toMatchObject([{ id: "bring1", question: "What should people bring?", answer: "A blanket" }]);
  }));
});

describe("co-hosts", () => {
  test("someone without a ticket to this Limicon is taken out and named, and nothing is saved", () => inApp(async (app) => {
    const [ada, grace, guest, refunded] = [await app.member(), await app.member({ first: "Grace" }), await app.person({ first: "Guest" }), await app.person({ first: "Rae" })];
    await app.ticket(refunded, "refunded");
    await accept(app, ada);
    const page = await app.as(ada).post("/members/host/new", await complete(app, { coHosts: [asCoHost(grace), asCoHost(guest), asCoHost(refunded)] }));
    expect(page.status).toBe(400);
    expect(page.actionData.errors.coHosts).toContain("Guest Example, Rae Example aren't registered");
    expect(page.actionData.input.coHosts).toEqual([{ id: grace.id, name: "Grace Example" }]);
    expect(await rowsOf(app, ada)).toEqual([]);
  }));

  test("a draft can't be published from the schedule once its co-host's ticket is refunded", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member({ first: "Grace" })];
    await accept(app, ada);
    const id = idIn((await app.as(ada).post("/members/host/new", await complete(app, { intent: "draft", coHosts: [asCoHost(grace)] }))).location);
    await app.db`update public.tickets set status = 'refunded' where profile_id = ${grace.id}`;
    const page = await app.as(ada).post("/members/schedule?view=hosting", { intent: "publish", sessionId: id });
    expect(page.actionData).toEqual({ sessionId: id, problems: ["A co-host isn't registered for this Limicon. Open Edit to change the co-hosts."] });
    expect(await saved(app, id)).toMatchObject({ published: false });
  }));

  test("a co-host can edit, the host stays the host, and a member taken off can no longer open it", () => inApp(async (app) => {
    const [ada, grace] = [await app.member({ first: "Ada" }), await app.member({ first: "Grace" })];
    await accept(app, ada);
    const id = idIn((await app.as(ada).post("/members/host/new", await complete(app, { coHosts: [asCoHost(grace)] }))).location);
    const renamed = await app.as(grace).post(`/members/host/${id}`, await complete(app, { title: "Renamed by Grace", coHosts: [asCoHost(grace), asCoHost(ada)] }));
    expect(renamed.location).toContain("saved=published");
    expect(await saved(app, id)).toMatchObject({ title: "Renamed by Grace" });
    const roles = await app.db<{ profile_id: string; role: string }[]>`select profile_id, role from public.session_hosts where session_id = ${id}`;
    expect(Object.fromEntries(roles.map((row) => [row.profile_id, row.role]))).toEqual({ [ada.id]: "host", [grace.id]: "co-host" });

    await app.as(ada).post(`/members/host/${id}`, await complete(app));
    expect((await app.as(grace).get(`/members/host/${id}`)).status).toBe(404);
    expect((await app.as(grace).post(`/members/host/${id}`, await complete(app, { title: "Too late" }))).status).toBe(404);
    expect(await saved(app, id)).toMatchObject({ title: "Listening circle" });
  }));

  test("the search finds members by name with their email masked, and nobody without a ticket", () => inApp(async (app) => {
    const tag = `Zq${crypto.randomUUID().slice(0, 8)}`;
    const ada = await app.member({ first: tag, last: "Lovelace" });
    await app.person({ first: tag, last: "Ticketless" });
    const page = await app.as(ada).get(`/members/host/people?q=${encodeURIComponent(`@${tag.toLowerCase()}`)}`);
    expect(page.json()).toEqual({ people: [{ id: ada.id, name: `${tag} Lovelace`, hint: "t•••@example.org" }] });
    expect(page.html).not.toContain(ada.email);
    expect((await app.as(ada).get("/members/host/people?q=%25")).json()).toEqual({ people: [] });
  }));
});

describe("changing a saved session", () => {
  test("someone else's session can't be opened, changed, deleted or have its series ended", () => inApp(async (app) => {
    const [ada, eve] = [await app.member(), await app.member()];
    const id = await app.session({ host: ada, title: "Ada's" });
    for (const fields of [await complete(app), { intent: "delete" }, { intent: "endSeries", lastDate: "2026-01-01" }]) {
      expect((await app.as(eve).post(`/members/host/${id}`, fields)).status).toBe(404);
    }
    expect((await app.as(eve).get(`/members/host/${id}`)).status).toBe(404);
    expect((await app.as(eve).get("/members/host/not-a-session")).status).toBe(404);
    expect(await saved(app, id)).toMatchObject({ title: "Ada's", published: true });
  }));

  test("a role with other privileges, such as Bookkeeper, opens only sessions its holder hosts", () => inApp(async (app) => {
    const [ada, bookkeeper] = [await app.member(), await app.helper(["orders"])];
    const { year } = await app.edition();
    const [draft, live] = [
      await app.session({ host: ada, title: "Ada's draft", published: false, startsAt: `${year}-03-21T12:00:00Z` }),
      await app.session({ host: ada, title: "Ada's session" }),
    ];
    expect((await app.as(bookkeeper).get(`/members/host/${draft}`)).status).toBe(404);
    expect((await app.as(bookkeeper).post(`/members/host/${live}`, { intent: "delete" })).status).toBe(404);
    expect((await app.as(bookkeeper).post("/members/schedule", { intent: "publish", sessionId: draft })).status).toBe(404);
    expect((await app.as(bookkeeper).get(`/members/schedule/${live}`)).text).not.toContain("Edit this session");
    expect([await saved(app, draft), await saved(app, live)]).toMatchObject([{ published: false }, { published: true }]);

    const own = await app.session({ host: bookkeeper, title: "Their own" });
    expect((await app.as(bookkeeper).get(`/members/host/${own}`)).status).toBe(200);
  }));

  test("once it has ended, hosts and admins are sent to its page and can't change or delete it here", () => inApp(async (app) => {
    const [ada, admin] = [await app.member(), await app.admin()];
    const id = await app.session({ host: ada, title: "Over", startsAt: new Date(Date.now() - 2 * 3600_000) });
    for (const who of [ada, admin]) {
      expect((await app.as(who).get(`/members/host/${id}`)).location).toBe(`/members/schedule/${id}`);
      expect((await app.as(who).post(`/members/host/${id}`, { intent: "delete" })).status).toBe(403);
      expect((await app.as(who).post(`/members/host/${id}`, await complete(app, { intent: "draft" }))).status).toBe(403);
    }
    expect(await saved(app, id)).toMatchObject({ title: "Over", published: true });
  }));

  test("a session under way keeps its start when edited, but can't move to another past time", () => inApp(async (app) => {
    const ada = await app.member();
    const { id: editionId } = await app.edition();
    // The form holds minutes, so the saved start does too.
    const start = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000);
    await app.db`update public.editions set starts_on = ${new Date(start.getTime() - 5 * 86_400_000).toISOString().slice(0, 10)} where id = ${editionId}`;
    const id = await app.session({ host: ada, startsAt: start });
    const at = (when: Date) => ({ date: when.toISOString().slice(0, 10), start: when.toISOString().slice(11, 16) });
    const moved = await app.as(ada).post(`/members/host/${id}`, await complete(app, { title: "Moved", ...at(new Date(start.getTime() - 86_400_000)) }));
    expect(moved.actionData.errors).toEqual({ date: "The date needs to be in the future." });
    expect((await app.as(ada).post(`/members/host/${id}`, await complete(app, { title: "Same time", ...at(start) }))).location).toContain("saved=published");
    expect(await saved(app, id)).toMatchObject({ title: "Same time", startsAt: start });
  }));

  test("taking it off the calendar says who has a place, then removes their RSVPs", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const { year } = await app.edition();
    const id = await app.session({ host: ada, startsAt: `${year}-03-21T12:00:00Z` });
    await app.rsvp(grace, id);
    expect((await app.as(ada).get(`/members/host/${id}`)).data("routes/members/host-edit").takeOff).toEqual({ registered: 1, ended: false });
    expect((await app.as(ada).post(`/members/host/${id}`, await complete(app, { intent: "draft" }))).location).toBe(`/members/host/${id}?saved=draft`);
    expect(await saved(app, id)).toMatchObject({ published: false });
    expect((await app.db`select 1 from public.session_rsvps where session_id = ${id}`).length).toBe(0);
  }));

  test("deleting it goes back to the list", () => inApp(async (app) => {
    const ada = await app.member();
    const id = await app.session({ host: ada });
    expect((await app.as(ada).post(`/members/host/${id}`, { intent: "delete" })).location).toBe("/members/host?deleted=1");
    expect(await saved(app, id)).toBeUndefined();
  }));

  test("ending a series removes the dates after the day chosen, and stays on a date that was kept", () => inApp(async (app) => {
    const ada = await app.member();
    await accept(app, ada);
    const { year } = await app.edition();
    await app.as(ada).post("/members/host/new", await complete(app, {
      repeat: "custom", extraDates: [`${year}-03-23`, `${year}-03-25`], extraStarts: ["12:00", "12:00"], sameDetails: true,
    }));
    const [first, second, third] = await rowsOf(app, ada);
    const page = await app.as(ada).post(`/members/host/${first!.id}`, { intent: "endSeries", lastDate: `${year}-03-23` });
    expect(page.location).toBe(`/members/host/${first!.id}?ended=1`);
    expect((await rowsOf(app, ada)).map((row) => row.id)).toEqual([first!.id, second!.id]);
    expect(await saved(app, third!.id)).toBeUndefined();
    expect((await app.as(ada).get(page.location!)).text).toContain("We removed 1 later date.");

    // Ending it before the date it's done from removes that one too, so there's nothing to stay on.
    const gone = await app.as(ada).post(`/members/host/${second!.id}`, { intent: "endSeries", lastDate: `${year}-03-21` });
    expect(gone.location).toBe("/members/host?deleted=1");
  }));

  test("a last date that isn't one ends nothing", () => inApp(async (app) => {
    const ada = await app.member();
    await accept(app, ada);
    const { year } = await app.edition();
    await app.as(ada).post("/members/host/new", await complete(app, { repeat: "custom", extraDates: [`${year}-03-23`], extraStarts: ["12:00"], sameDetails: true }));
    const [first] = await rowsOf(app, ada);
    for (const lastDate of ["", "soon", `${year}-13-45`]) {
      expect((await app.as(ada).post(`/members/host/${first!.id}`, { intent: "endSeries", lastDate })).location).toBe(`/members/host/${first!.id}?ended=0`);
    }
    expect((await rowsOf(app, ada)).length).toBe(2);
  }));

  test("a session whose host is deactivated can't go on the calendar, though a co-host can still save it", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    const id = await app.session({ host: ada, coHosts: [grace], published: false });
    await app.db`update public.profiles set deactivated_at = now() where id = ${ada.id}`;
    const fields = await complete(app, { coHosts: [asCoHost(grace)] });
    const refused = await app.as(grace).post(`/members/host/${id}`, fields);
    expect(refused.actionData.errors.coHosts).toContain("deactivated account");
    expect((await app.as(grace).post("/members/schedule", { intent: "publish", sessionId: id })).actionData.problems[0]).toContain("deactivated account");
    expect((await app.as(grace).post(`/members/host/${id}`, { ...fields, intent: "draft" })).location).toContain("saved=draft");
    expect(await saved(app, id)).toMatchObject({ title: "Listening circle", published: false });
  }));
});

test("a form that doesn't say what to do is refused, and leaves a session on the calendar", () => inApp(async (app) => {
  const ada = await app.member();
  const id = await app.session({ host: ada });
  for (const intent of ["", "save", "Publish"]) {
    expect((await app.as(ada).post(`/members/host/${id}`, await complete(app, { intent }))).status).toBe(400);
  }
  expect(await saved(app, id)).toMatchObject({ title: "A session", published: true });
}));
