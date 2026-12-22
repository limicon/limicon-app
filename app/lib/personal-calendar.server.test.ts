import { afterEach, expect, test, vi } from "vitest";

import { busyItems, calendarConnection, connectCalendar, consentUrl, disconnectCalendar, ownItems, personalCalendarConfig, readAccess, readOwnCalendar, seal, unseal } from "./personal-calendar.server";
import { connectTestDb } from "./test-db";

const db = connectTestDb();
const config = { clientId: "id", clientSecret: "secret" };
const SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const BUSY_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";
const range = { from: new Date("2027-03-01T00:00:00Z"), to: new Date("2027-04-01T00:00:00Z") };

afterEach(() => vi.unstubAllGlobals());

test("it's off until both settings are in, and asks only for what was chosen", () => {
  expect(personalCalendarConfig({ GOOGLE_PERSONAL_CALENDAR_CLIENT_ID: "id" })).toBeNull();
  const url = new URL(consentUrl(config, "https://app.example.org/", "state", "full"));
  expect(url.searchParams.get("scope")).toBe(SCOPE);
  expect(new URL(consentUrl(config, "https://app.example.org/", "state", "busy")).searchParams.get("scope")).toBe(BUSY_SCOPE);
  // Anything unclear means the smaller one.
  expect([readAccess("full"), readAccess("busy"), readAccess(null), readAccess("FULL")]).toEqual(["full", "busy", "busy", "busy"]);
  expect(url.searchParams.get("redirect_uri")).toBe("https://app.example.org/admin/schedule/google");
});

test("a saved token opens only for its own person and client", async () => {
  const sealed = await seal(config, "ada", "token");
  expect(sealed).not.toContain("token");
  expect(await unseal(config, "ada", sealed)).toBe("token");
  expect(await unseal(config, "bo", sealed)).toBeNull();
  expect(await unseal({ ...config, clientSecret: "new" }, "ada", sealed)).toBeNull();
});

test("declined and cancelled events, and the team's own, stay out; whole days end on their last day", () => {
  const at = { start: { dateTime: "2027-03-17T10:00:00Z" }, end: { dateTime: "2027-03-17T11:00:00Z" } };
  const items = ownItems(
    [
      { id: "a", summary: "Dentist", htmlLink: "https://www.google.com/calendar/event?eid=1", ...at },
      { id: "b", attendees: [{ self: true, responseStatus: "declined" }], ...at },
      { id: "c", status: "cancelled", ...at },
      { id: "x1", iCalUID: "team1@google.com", ...at },
      { id: "d", htmlLink: "https://evil.example/", start: { date: "2027-03-20" }, end: { date: "2027-03-23" } },
    ],
    new Set(["team1"]),
  );
  expect(items).toEqual([
    { id: "a", title: "Dentist", href: "https://www.google.com/calendar/event?eid=1", startsAt: at.start.dateTime, endsAt: at.end.dateTime, allDay: false },
    { id: "d", title: "Busy", href: null, first: "2027-03-20", last: "2027-03-22", allDay: true },
  ]);
});

test("connecting, reading, losing access and disconnecting", async () => {
  await db.inRolledBackTransaction(async (tx) => {
    const [user] = await tx<{ id: string }[]>`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${`p-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated') returning id`;
    const id = user!.id;
    let token: unknown = { access_token: "a", refresh_token: "r", scope: "openid" };
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (address: string) => {
      const url = new URL(String(address));
      calls.push(url.pathname);
      if (url.pathname === "/token") return Response.json(token);
      if (url.pathname.endsWith("/calendarList")) return Response.json({ items: [{ id: "me@example.org", primary: true }, { id: "hidden" }, { id: "gone", selected: true }] });
      if (url.pathname.includes("gone")) return Response.json({}, { status: 404 });
      return Response.json({ items: [{ id: "a", summary: "Dentist", start: { dateTime: "2027-03-17T10:00:00Z" }, end: { dateTime: "2027-03-17T11:00:00Z" } }] });
    });
    // Continuing on Google's page without ticking the calendar gives nothing to read.
    expect(await connectCalendar(tx, config, "https://app.example.org", id, "code", "full")).toBe(false);
    expect(await readOwnCalendar(tx, config, id, range)).toEqual({ ok: false, reason: "none" });

    token = { access_token: "a", refresh_token: "r", scope: SCOPE };
    expect(await connectCalendar(tx, config, "https://app.example.org", id, "code", "full")).toBe(true);
    expect(await readOwnCalendar(tx, config, id, range)).toMatchObject({ ok: true, items: [{ title: "Dentist" }] });
    expect(calls.some((path) => path.includes("hidden"))).toBe(false);

    token = { error: "invalid_grant" };
    expect(await readOwnCalendar(tx, config, id, range)).toEqual({ ok: false, reason: "broken" });
    expect(await calendarConnection(tx, id)).toEqual({ status: "broken", access: "full" });
    await disconnectCalendar(tx, config, id);
    expect(await calendarConnection(tx, id)).toEqual({ status: "none", access: "busy" });
    expect(calls.at(-1)).toBe("/revoke");
  });
});

test("sharing only when they're busy asks Google for nothing else, and shows times without names", async () => {
  expect(busyItems([{ start: "2027-03-17T10:00:00Z", end: "2027-03-17T11:00:00Z" }])).toEqual([
    { id: "busy-2027-03-17T10:00:00Z", title: "Busy", href: null, startsAt: "2027-03-17T10:00:00Z", endsAt: "2027-03-17T11:00:00Z", allDay: false },
  ]);
  await db.inRolledBackTransaction(async (tx) => {
    const [user] = await tx<{ id: string }[]>`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${`p-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated') returning id`;
    const id = user!.id;
    let scope = SCOPE;
    let answer: unknown = { calendars: { primary: { busy: [{ start: "2027-03-17T10:00:00Z", end: "2027-03-17T11:00:00Z" }] } } };
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (address: string, init: RequestInit) => {
      const url = new URL(String(address));
      if (url.pathname === "/token") return Response.json({ access_token: "a", refresh_token: "r", scope });
      calls.push(`${init.method} ${url.pathname} ${init.body}`);
      return Response.json(answer);
    });
    // The other permission isn't the one they chose.
    expect(await connectCalendar(tx, config, "https://app.example.org", id, "code", "busy")).toBe(false);
    scope = BUSY_SCOPE;
    expect(await connectCalendar(tx, config, "https://app.example.org", id, "code", "busy")).toBe(true);
    expect(await calendarConnection(tx, id)).toEqual({ status: "connected", access: "busy" });
    expect(await readOwnCalendar(tx, config, id, range)).toMatchObject({ ok: true, items: [{ title: "Busy", href: null }] });
    expect(calls).toEqual([`POST /calendar/v3/freeBusy ${JSON.stringify({ timeMin: range.from.toISOString(), timeMax: range.to.toISOString(), items: [{ id: "primary" }] })}`]);

    answer = { calendars: { primary: { errors: [{ reason: "notFound" }], busy: [] } } };
    expect(await readOwnCalendar(tx, config, id, range)).toEqual({ ok: false, reason: "unreachable" });
  });
});
