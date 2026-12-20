import { afterEach, expect, test, vi } from "vitest";

import type { EventInput } from "./admin-events";
import { runAdminEventSync } from "./admin-event-sync.server";
import { deleteAdminEvent, getAdminEvent, getAdminEventOn, getShows, listAdminEvents, listCommitments, listGuestOptions, listMyAdminEvents, listOverlay, saveAdminEvent, setShown, type Scope } from "./admin-events.server";
import type { Db } from "./db.server";
import type { GoogleCalendarConfig } from "./google-calendar.server";
import { connectTestDb } from "./test-db";

const db = connectTestDb();

afterEach(() => vi.unstubAllGlobals());

const config: GoogleCalendarConfig = {
  clientId: "id", clientSecret: "secret", refreshToken: "refresh", scheduleCalendarId: "s", invitesCalendarId: "i", appUrl: "https://app.example.org", liminal: null,
};

async function inRolledBackTransaction(work: (tx: Db) => Promise<void>) {
  await db.inRolledBackTransaction(async (tx) => {
    // Only this test's events, and no calendar made yet.
    await tx`delete from public.admin_event_sync`;
    await tx`delete from public.admin_event_sent`;
    await tx`delete from public.app_calendars`;
    await work(tx);
  });
}

async function person(tx: Db, first: string, teams: string[] | null = []) {
  const email = `${first.toLowerCase()}-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
  await tx`update public.profiles set first_name = ${first}, last_name = 'Zq' where id = ${user!.id}`;
  if (teams) await tx`insert into public.admin_permissions (profile_id, permission, teams) values (${user!.id}, 'full', ${teams}::text[])`;
  return { id: user!.id, email };
}

const teamGroup = async (tx: Db, team: string) => (await tx<{ id: string }[]>`select id from public.inbox_groups where team = ${team}`)[0]!.id;
const input = (guests: EventInput["guests"], over: Partial<EventInput> = {}): EventInput => ({
  title: "Planning", startsAt: new Date("2099-03-17T13:00:00Z"), endsAt: new Date("2099-03-17T14:00:00Z"), timeZone: "America/Toronto", meetingLink: null, description: null, guests, repeat: null, repeatUntil: null, ...over,
});
const target = (id: string, on = "2099-03-17", scope: Scope = "one") => ({ id, on, scope });
const always = { now: new Date("2099-01-01T00:00:00Z"), past: false, keyword: null };

/** Stands in for Google, with one calendar per id and each event's last body. */
function fakeGoogle() {
  const events = new Map<string, { summary: string; attendees: { email: string; responseStatus?: string }[] }>();
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    const url = new URL(String(address));
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "token", expires_in: 3600 });
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const [, , , ...path] = url.pathname.split("/");
    calls.push(`${method} ${path[0] === "users" ? "list" : path[2] ? "event" : "calendar"}${url.searchParams.get("sendUpdates") ? ` ${url.searchParams.get("sendUpdates")}` : ""}`);
    if (path[0] === "users") return Response.json({ items: [] });
    if (!path[2]) return Response.json({ id: "admin@group.calendar.google.com" });
    const id = path[3] ?? body.id;
    if (method === "GET") return events.has(id) ? Response.json(events.get(id)) : Response.json({}, { status: 404 });
    if (method === "DELETE") return new Response(null, { status: events.delete(id) ? 204 : 410 });
    events.set(id, body);
    return Response.json(body);
  });
  return { calls, events };
}

test("people are invited by name, through a team as it is now, or by address, and see it on My Schedule", async () => {
  await inRolledBackTransaction(async (tx) => {
    const [ada, tess] = [await person(tx, "Ada", ["organizing"]), await person(tx, "Tess", ["tech"])];
    const [bo, member] = [await person(tx, "Bo"), await person(tx, "Mia", null)];
    const group = await teamGroup(tx, "tech");
    const options = (await listGuestOptions(tx)).map((o) => o.key);
    expect(options).toContain(`group:${group}`);
    expect(options).toContain(`person:${ada.id}`);
    expect(options).not.toContain(`person:${member.id}`);

    const saved = (await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }, { groupId: group }, { email: "guest@example.org" }]))) as { id: string };
    const mine = async (who: { id: string }) => (await listMyAdminEvents(tx, who.id, always)).map((e) => e.id);
    expect(await mine(ada)).toContain(saved.id);
    expect(await mine(tess)).toContain(saved.id);
    expect(await mine(bo)).not.toContain(saved.id);
    await tx`update public.admin_permissions set teams = '{tech}' where profile_id = ${bo.id}`;
    expect(await mine(bo)).toContain(saved.id);

    const event = (await getAdminEvent(tx, saved.id))!;
    expect(event).toMatchObject({ createdBy: "Ada Zq" });
    expect(event.guests.map((g) => g.kind)).toEqual(["group", "person", "email"]);
    expect((await listAdminEvents(tx, { from: new Date("2099-03-17T13:30:00Z"), to: new Date("2099-03-18T00:00:00Z") })).map((e) => e.id)).toContain(saved.id);

    // Nobody who isn't an admin can be picked, though their address could be typed.
    expect(await saveAdminEvent(tx, ada.id, input([{ profileId: member.id }]))).toBe("guests");
    expect(await deleteAdminEvent(tx, target(saved.id))).toBe(true);
    expect(await saveAdminEvent(tx, ada.id, input([]), target(saved.id))).toBe("gone");
  });
});

test("Limicon's calendar holds its sessions, and Liminal's the year-round ones, published only", async () => {
  await inRolledBackTransaction(async (tx) => {
    const [edition] = await tx<{ id: number }[]>`insert into public.editions (year) values (2102) on conflict (year) do update set year = excluded.year returning id`;
    const session = async (title: string, editionId: number | null, yearRound: boolean, published = true) => {
      await tx`
        insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published, year_round)
        values (${editionId}, ${title}, '{dialog}', '2099-03-17T12:00:00Z', '2099-03-17T13:00:00Z', 'UTC', ${published}, ${yearRound})
      `;
    };
    await session("Zq Limicon only", edition!.id, false);
    await session("Zq both", edition!.id, true);
    await session("Zq draft", edition!.id, true, false);
    const range = { from: new Date("2099-03-17T00:00:00Z"), to: new Date("2099-03-18T00:00:00Z") };
    const titles = async (which: "limicon" | "liminal") => (await listOverlay(tx, which, range)).map((s) => s.title).filter((t) => t.startsWith("Zq"));
    expect(await titles("limicon")).toEqual(["Zq both", "Zq Limicon only"]);
    expect(await titles("liminal")).toEqual(["Zq both"]);
  });
});

test("Google invites the guests on a calendar made the first time, keeps their answers, and follows the team", async () => {
  await inRolledBackTransaction(async (tx) => {
    const google = fakeGoogle();
    const [ada, tess] = [await person(tx, "Ada", ["organizing"]), await person(tx, "Tess", ["tech"])];
    const group = await teamGroup(tx, "tech");
    const { id } = (await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }, { groupId: group }]))) as { id: string };
    const sent = () => [...google.events.values()][0]!;
    const emails = () => sent().attendees.map((a) => a.email).filter((e) => [ada.email, tess.email].includes(e)).sort();

    await runAdminEventSync(tx, config);
    expect(google.calls).toEqual(["GET list", "POST calendar", "POST event all"]);
    expect(emails()).toEqual([ada.email, tess.email].sort());
    await runAdminEventSync(tx, config);
    expect(google.calls).toHaveLength(3);

    // Ada says yes; moving the event keeps that.
    sent().attendees.find((a) => a.email === ada.email)!.responseStatus = "accepted";
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }, { groupId: group }], { title: "Moved" }), target(id));
    await runAdminEventSync(tx, config);
    expect(sent().summary).toBe("Moved");
    expect(sent().attendees.find((a) => a.email === ada.email)!.responseStatus).toBe("accepted");

    // Leaving the Tech Team takes Tess off without anyone touching the event.
    await tx`update public.admin_permissions set teams = '{}' where profile_id = ${tess.id}`;
    await runAdminEventSync(tx, config);
    expect(emails()).toEqual([ada.email]);

    await deleteAdminEvent(tx, target(id));
    await runAdminEventSync(tx, config);
    expect(google.events.size).toBe(0);
    expect(google.calls.at(-1)).toBe("DELETE event all");
    expect(await tx`select 1 from public.admin_event_sync`).toHaveLength(0);
  });
});

test("something already over isn't sent, and a failed send stays queued", async () => {
  await inRolledBackTransaction(async (tx) => {
    const google = fakeGoogle();
    const ada = await person(tx, "Ada");
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], { startsAt: new Date("2020-01-01T10:00:00Z"), endsAt: new Date("2020-01-01T11:00:00Z") }));
    await runAdminEventSync(tx, config);
    expect(google.events.size).toBe(0);

    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (address: string) => (String(address).includes("oauth2") ? Response.json({ access_token: "t", expires_in: 3600 }) : Response.json({ error: { message: "down" } }, { status: 500 })));
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }]));
    await tx`insert into public.app_calendars (key, calendar_id) values ('admin', 'made')`;
    await runAdminEventSync(tx, config);
    expect(await tx`select last_error from public.admin_event_sync`).toEqual([{ last_error: expect.stringContaining("down") }]);
  });
});

test("a repeating event can change on one date, from a date on, or everywhere, and lose dates the same ways", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await person(tx, "Ada", ["organizing"]);
    // Tuesdays at 9:00 in Toronto, without end.
    const weekly = (over: Partial<EventInput> = {}) => input([{ profileId: ada.id }], { repeat: "weekly", ...over });
    const { id } = (await saveAdminEvent(tx, ada.id, weekly())) as { id: string };
    const shown = async () =>
      (await listAdminEvents(tx, { from: new Date("2099-03-01T00:00:00Z"), to: new Date("2099-04-15T00:00:00Z") })).filter((e) => e.guests.some((g) => g.key === `person:${ada.id}`)).map((e) => `${e.title} ${e.on.slice(5)}`);
    expect(await shown()).toEqual(["Planning 03-17", "Planning 03-24", "Planning 03-31", "Planning 04-07", "Planning 04-14"]);

    const on24 = { startsAt: new Date("2099-03-25T13:00:00Z"), endsAt: new Date("2099-03-25T14:00:00Z") };
    expect(await saveAdminEvent(tx, ada.id, weekly({ ...on24, title: "Once" }), target(id, "2099-03-24"))).not.toBe("gone");
    expect(await shown()).toEqual(["Planning 03-17", "Once 03-25", "Planning 03-31", "Planning 04-07", "Planning 04-14"]);
    // That date is no longer part of it, so an old page can't change it again.
    expect(await saveAdminEvent(tx, ada.id, weekly(on24), target(id, "2099-03-24"))).toBe("gone");

    const on7 = { startsAt: new Date("2099-04-07T13:00:00Z"), endsAt: new Date("2099-04-07T14:00:00Z") };
    const later = (await saveAdminEvent(tx, ada.id, weekly({ ...on7, title: "New" }), target(id, "2099-04-07", "later"))) as { id: string };
    expect(await shown()).toEqual(["Planning 03-17", "Once 03-25", "Planning 03-31", "New 04-07", "New 04-14"]);

    expect(await deleteAdminEvent(tx, target(later.id, "2099-04-14", "one"))).toBe(true);
    expect(await getAdminEventOn(tx, later.id, "2099-04-21")).toMatchObject({ on: "2099-04-21" });
    await saveAdminEvent(tx, ada.id, weekly({ startsAt: new Date("2099-03-31T15:00:00Z"), endsAt: new Date("2099-03-31T16:00:00Z"), repeatUntil: "2099-04-06", title: "All" }), target(id, "2099-03-31", "all"));
    expect(await shown()).toEqual(["All 03-17", "Once 03-25", "All 03-31", "New 04-07"]);
    // With its last date gone, the event is too.
    await deleteAdminEvent(tx, target(id, "2099-03-17", "later"));
    expect(await getAdminEvent(tx, id)).toBeNull();
    expect(await shown()).toEqual(["Once 03-25", "New 04-07"]);
  });
});

test("Google gets a repeating event once, and goes on sending it while it has dates ahead", async () => {
  await inRolledBackTransaction(async (tx) => {
    const google = fakeGoogle();
    const ada = await person(tx, "Ada", ["organizing"]);
    const past = { startsAt: new Date("2020-01-07T14:00:00Z"), endsAt: new Date("2020-01-07T15:00:00Z"), repeat: "weekly" as const };
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], past));
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], { ...past, repeatUntil: "2020-02-01" }));
    await runAdminEventSync(tx, config);
    expect([...google.events.values()]).toEqual([expect.objectContaining({ recurrence: ["RRULE:FREQ=WEEKLY"] })]);
  });
});

test("people are booked for sessions they have a place at or host, and events they're invited to", async () => {
  await inRolledBackTransaction(async (tx) => {
    const [ada, bo] = [await person(tx, "Ada", ["organizing"]), await person(tx, "Bo", ["organizing"])];
    const [edition] = await tx<{ id: number }[]>`insert into public.editions (year) values (2102) on conflict (year) do update set year = excluded.year returning id`;
    const session = async (title: string) => (await tx<{ id: string }[]>`
      insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published)
      values (${edition!.id}, ${title}, '{dialog}', '2099-03-24T13:30:00Z', '2099-03-24T14:30:00Z', 'UTC', true) returning id
    `)[0]!.id;
    const [going, waiting, hosting] = [await session("Going"), await session("Waiting"), await session("Hosting")];
    await session("Neither");
    await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${going}, ${ada.id}, 'registered'), (${waiting}, ${ada.id}, 'waitlisted')`;
    await tx`insert into public.session_hosts (session_id, profile_id, role) values (${hosting}, ${ada.id}, 'host')`;
    const { id } = (await saveAdminEvent(tx, bo.id, input([{ profileId: ada.id }], { repeat: "weekly" }))) as { id: string };
    const day = { from: new Date("2099-03-24T00:00:00Z"), to: new Date("2099-03-25T00:00:00Z") };
    const booked = await listCommitments(tx, ada.id, day, true);
    expect(booked.map((b) => b.title)).toEqual(["Going", "Hosting", "Planning"]);
    expect(booked[2]!.key).toBe(`${id}:2099-03-24`);
    expect((await listCommitments(tx, ada.id, day, false)).map((b) => b.title)).toEqual(["Going", "Hosting"]);
    expect(await listCommitments(tx, bo.id, day, true)).toEqual([]);
  });
});

test("each person's calendars stay as they left them", async () => {
  await inRolledBackTransaction(async (tx) => {
    const [ada, bo] = [await person(tx, "Ada"), await person(tx, "Bo")];
    expect(await getShows(tx, ada.id)).toEqual({ limicon: false, liminal: false, own: true });
    await setShown(tx, ada.id, "limicon", true);
    await setShown(tx, ada.id, "own", false);
    expect(await getShows(tx, ada.id)).toEqual({ limicon: true, liminal: false, own: false });
    await setShown(tx, ada.id, "limicon", false);
    expect(await getShows(tx, ada.id)).toEqual({ limicon: false, liminal: false, own: false });
    expect(await getShows(tx, bo.id)).toEqual({ limicon: false, liminal: false, own: true });
  });
});
