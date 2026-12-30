import { afterEach, describe, expect, test, vi } from "vitest";

import { DEFAULT_PHONE_ALERTS } from "../../lib/admin-alerts";
import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();
afterEach(() => vi.unstubAllGlobals());

const organizer = (app: TestApp, first = "Ada") => app.admin({ first, teams: ["organizing"] });
const schedule = "/admin/schedule";

/** An event's form, an hour on March 3, 2031 in Toronto unless told otherwise. */
const event = (fields = {}) => ({ intent: "save", title: "Planning", date: "2031-03-03", time: "10:00", minutes: 60, zone: "America/Toronto", ...fields });
/** That month's events with this title, as the page has them. */
const shown = async (app: TestApp, who: Person, title: string, date = "2031-03-03") =>
  ((await app.as(who).get(`${schedule}?date=${date}`)).data("routes/admin/schedule").events as { id: string; title: string; on: string; startsAt: Date; clashes: string[] }[]).filter((e) => e.title === title);

describe("the Organizing Team's Schedule", () => {
  test("anyone on the team adds, changes and deletes an event, which keeps the clock time of the zone it was written in", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    const title = `Planning ${crypto.randomUUID().slice(0, 8)}`;
    expect((await app.as(ada).post(schedule, event({ title, guest: [`person:${bo.id}`, "email:guest@example.org"] }))).actionData).toEqual({ ok: true });
    const [made] = await shown(app, bo, title);
    expect(made).toMatchObject({ startsAt: new Date("2031-03-03T15:00:00Z"), createdBy: "Ada Example", guests: expect.arrayContaining([expect.objectContaining({ name: "Bo Example" }), expect.objectContaining({ key: "email:guest@example.org" })]) });

    expect((await app.as(bo).post(schedule, event({ title, id: made!.id, time: "11:30" }))).actionData).toEqual({ ok: true });
    expect((await shown(app, ada, title)).map((e) => e.startsAt)).toEqual([new Date("2031-03-03T16:30:00Z")]);
    expect((await app.as(bo).post(schedule, { intent: "delete", id: made!.id })).actionData).toEqual({ ok: true });
    expect(await shown(app, ada, title)).toEqual([]);

    const gone = { ok: false, problem: expect.stringContaining("Someone has deleted this event") };
    expect((await app.as(ada).post(schedule, event({ title, id: made!.id }))).actionData).toEqual(gone);
    expect((await app.as(ada).post(schedule, { intent: "delete", id: made!.id })).actionData).toEqual(gone);
  }));

  test("deleting one date of a repeating event leaves the others, unless told otherwise", () => inApp(async (app) => {
    const ada = await organizer(app);
    const title = `Weekly ${crypto.randomUUID().slice(0, 8)}`;
    await app.as(ada).post(schedule, event({ title, repeat: "weekly", until: "2031-03-24" }));
    const dates = async () => (await shown(app, ada, title)).map((e) => e.on);
    expect(await dates()).toEqual(["2031-03-03", "2031-03-10", "2031-03-17", "2031-03-24"]);
    const id = (await shown(app, ada, title))[0]!.id;
    // A date it doesn't have, or none at all, deletes nothing.
    for (const on of ["2031-03-11", ""]) expect((await app.as(ada).post(schedule, { intent: "delete", id, on })).actionData.ok).toBe(false);
    await app.as(ada).post(schedule, { intent: "delete", id, on: "2031-03-10" });
    expect(await dates()).toEqual(["2031-03-03", "2031-03-17", "2031-03-24"]);
    await app.as(ada).post(schedule, { intent: "delete", id, on: "2031-03-17", scope: "later" });
    expect(await dates()).toEqual(["2031-03-03"]);
  }));

  test("only admins and groups can be invited by name, and an unknown action or a broken form saves nothing", () => inApp(async (app) => {
    const [ada, member, helper] = [await organizer(app), await app.member(), await app.helper(["inbox"])];
    const title = `Private ${crypto.randomUUID().slice(0, 8)}`;
    const save = async (fields: object) => (await app.as(ada).post(schedule, event({ title, ...fields }))).actionData;
    for (const who of [member, helper]) {
      expect(await save({ guest: `person:${who.id}` })).toEqual({ ok: false, errors: { guests: expect.stringContaining("no longer an admin or a group") } });
    }
    expect(await save({ title: "", time: "25:00" })).toEqual({ ok: false, errors: { title: "Give the event a title.", when: "Choose a date and a start time." } });
    for (const fields of [{ intent: "burn" }, { id: "7" }]) expect(await save(fields)).toEqual({ ok: false, problem: "Unknown action." });
    expect(await shown(app, ada, title)).toEqual([]);
  }));

  test("each person's choice of calendars to show is their own", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    const title = `Drum circle ${crypto.randomUUID().slice(0, 8)}`;
    await app.session({ title, startsAt: "2031-03-05T15:00:00Z" });
    await app.session({ title, startsAt: "2031-03-06T15:00:00Z", published: false });
    await app.as(ada).post(schedule, { intent: "show", calendar: "limicon", on: "true" });
    const limicon = async (who: Person) => (await app.as(who).get(`${schedule}?date=2031-03-03`)).data("routes/admin/schedule").limicon.filter((s: { title: string }) => s.title === title).length;
    expect([await limicon(ada), await limicon(bo)]).toEqual([1, 0]);
    await app.as(ada).post(schedule, { intent: "show", calendar: "limicon", on: "false" });
    expect(await limicon(ada)).toBe(0);
  }));

  test("warns of what the viewer is booked for at the time in the form, and nobody else's", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    await app.session({ title: "My workshop", host: ada, startsAt: "2031-03-03T15:30:00Z" });
    const clashes = async (who: Person, query: Record<string, string> = {}) =>
      (await app.as(who).get(`${schedule}/busy?${new URLSearchParams({ date: "2031-03-03", time: "10:00", zone: "America/Toronto", minutes: "60", ...query })}`)).json().clashes;
    expect([await clashes(ada), await clashes(bo)]).toEqual([["My workshop"], []]);
    // One that ends as the session starts is no clash.
    expect(await clashes(ada, { minutes: "30" })).toEqual([]);
    for (const [name, value] of [["date", "soon"], ["time", "ten"], ["zone", "Mars/Base"], ["minutes", "-5"]] as const) expect(await clashes(ada, { [name]: value })).toEqual([]);
  }));
});

describe("connecting one's own Google calendar", () => {
  const google = `${schedule}/google`;
  /** Sets up the Google client, with Google giving lasting access to whoever finishes. */
  function connectable(app: TestApp) {
    app.env.GOOGLE_PERSONAL_CALENDAR_CLIENT_ID = "client";
    app.env.GOOGLE_PERSONAL_CALENDAR_CLIENT_SECRET = "secret";
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      return Response.json({ access_token: "a", refresh_token: "lasting-access", scope: "https://www.googleapis.com/auth/calendar.freebusy" });
    });
    return calls;
  }
  const connected = async (app: TestApp, who: Person) => (await app.as(who).get(schedule)).data("routes/admin/schedule").own;

  test("works only in the browser and account that asked for it", () => inApp(async (app) => {
    const [ada, bo] = [await organizer(app, "Ada"), await organizer(app, "Bo")];
    const calls = connectable(app);
    const asked = await app.as(ada).post(google);
    const consent = new URL(asked.location!);
    expect(consent.origin).toBe("https://accounts.google.com");
    // Only busy times, unless they choose to share everything.
    expect(consent.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/calendar.freebusy");
    const full = await app.as(ada).post(google, { access: "full" });
    expect(new URL(full.location!).searchParams.get("scope")).toBe("https://www.googleapis.com/auth/calendar.readonly");
    const state = consent.searchParams.get("state")!;
    const cookie = asked.headers.get("Set-Cookie")!;
    expect(cookie).toContain("HttpOnly");
    const back = (who: Person, sent: string | undefined, query = `state=${encodeURIComponent(state)}&code=c`) => app.as(who).get(`${google}?${query}`, { cookie: sent });
    const kept = cookie.split(";")[0]!;

    for (const failed of [await back(ada, undefined), await back(bo, kept), await back(ada, kept, `state=other.${ada.id}&code=c`), await back(ada, kept, `state=${state}&error=access_denied`)]) {
      expect(failed.location).toBe(`${schedule}?google=failed`);
    }
    expect(calls).toEqual([]);
    expect((await back(ada, kept)).location).toBe(`${schedule}?google=connected`);
    expect([await connected(app, ada), await connected(app, bo)]).toEqual(["connected", "none"]);
    // The access is stored encrypted.
    const [row] = await app.db`select token_sealed from public.personal_calendars where profile_id = ${ada.id}`;
    expect(atob(row!.token_sealed)).not.toContain("lasting-access");

    expect((await app.as(ada).post(google, { intent: "disconnect" })).location).toBe(`${schedule}?google=disconnected`);
    expect(calls.at(-1)).toBe("https://oauth2.googleapis.com/revoke");
    expect(await connected(app, ada)).toBe("none");
  }));

  test("isn't offered until Google's client is set up, and reads at most a page of days", () => inApp(async (app) => {
    const ada = await organizer(app);
    expect(await connected(app, ada)).toBe("off");
    expect((await app.as(ada).post(google)).location).toBe(schedule);
    const calls = connectable(app);
    for (const query of ["", "?first=2031-03-10&last=2031-03-01", "?first=2031-01-01&last=2031-12-31"]) {
      expect((await app.as(ada).get(`${schedule}/mine${query}`)).json()).toEqual({ ok: false, reason: "unreachable" });
    }
    expect(calls).toEqual([]);
  }));
});

describe("each person's Settings", () => {
  const settings = "/admin/settings";
  const saved = async (app: TestApp, who: Person) => (await app.as(who).get(settings)).data("routes/admin/settings");

  test("keeps their choice of emails, leaving out what their role doesn't cover", () => inApp(async (app) => {
    const [helper, other] = [await app.helper(["website"]), await app.helper(["website"])];
    const done = await app.as(helper).post(settings, { intent: "emails", delivery: "each", alert: ["task_assigned", "inbox_new", "incident_new"] });
    expect(done.actionData).toEqual({ saved: "emails" });
    expect((await saved(app, helper)).settings).toMatchObject({ scheduled: false, alerts: ["task_assigned"] });
    expect((await saved(app, other)).settings).toEqual({ scheduled: false, alerts: [], phone: [...DEFAULT_PHONE_ALERTS], times: [] });
  }));

  test("a signature is for those who open the inbox, and has a length", () => inApp(async (app) => {
    const [inbox, website] = [await app.helper(["inbox"]), await app.helper(["website"])];
    expect((await app.as(website).post(settings, { intent: "signature", signature: "Hi" })).status).toBe(400);
    expect(await saved(app, website)).toMatchObject({ canInbox: false, signature: "" });
    expect((await app.as(inbox).post(settings, { intent: "signature", signature: "Ina\r\nLimicon " })).actionData).toEqual({ saved: "signature" });
    expect((await saved(app, inbox)).signature).toBe("Ina\nLimicon");
    const long = await app.as(inbox).post(settings, { intent: "signature", signature: "x".repeat(20_000) });
    expect(long.actionData).toMatchObject({ signatureError: expect.stringContaining("Keep your signature under") });
    expect((await saved(app, inbox)).signature).toBe("Ina\nLimicon");
    expect((await app.as(inbox).post(settings, { intent: "burn" })).status).toBe(400);
  }));
});
