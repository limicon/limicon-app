import { afterEach, expect, test, vi } from "vitest";

import { fakeGoogle, googleConfig as config } from "../test/google-calendar";
import { adminEventGoogleId, type EventInput } from "./admin-events";
import { runAdminEventSync } from "./admin-event-sync.server";
import { deleteAdminEvent, getAdminEvent, listAdminEvents, saveAdminEvent } from "./admin-events.server";
import type { Db } from "./db.server";
import { connectTestDb } from "./test-db";

const db = connectTestDb();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Google = ReturnType<typeof fakeGoogle>;
async function scene(work: (tx: Db, google: Google, sync: () => Promise<void>) => Promise<void>) {
  await db.inRolledBackTransaction(async (tx) => {
    for (const table of ["admin_event_sync", "admin_event_sent", "admin_events", "app_calendars", "admin_google_series"]) await tx`delete from ${tx(`public.${table}`)}`;
    await work(tx, fakeGoogle(), () => runAdminEventSync(tx, config, { read: true, maxEvents: 20 }));
  });
}

async function person(tx: Db, first: string, teams: string[] | null = ["organizing"]) {
  const email = `${first.toLowerCase()}-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
  await tx`update public.profiles set first_name = ${first}, last_name = 'Zq' where id = ${user!.id}`;
  if (teams) await tx`insert into public.admin_permissions (profile_id, permission, teams) values (${user!.id}, 'full', ${teams}::text[])`;
  return { id: user!.id, email };
}

const at = (iso: string) => ({ dateTime: iso, timeZone: "America/Toronto" });
const byHand = { summary: "Lunch", start: at("2099-03-17T12:00:00-04:00"), end: at("2099-03-17T13:00:00-04:00") };
const input = (guests: EventInput["guests"], over: Partial<EventInput> = {}): EventInput => ({
  title: "Planning", startsAt: new Date("2099-03-17T13:00:00Z"), endsAt: new Date("2099-03-17T14:00:00Z"), timeZone: "America/Toronto", meetingLink: null, description: null, guests, repeat: null, repeatUntil: null, ...over,
});
const all = (tx: Db, from = "2099-03-01", to = "2099-04-15") => listAdminEvents(tx, { from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T00:00:00Z`) });
const shown = async (tx: Db) => (await all(tx)).map((e) => `${e.title} ${e.on.slice(5)}`);
const writes = (google: Google) => google.calls.filter((c) => /^(POST|PUT|DELETE) event/.test(c));

test("an event added on Google shows in the app with its guests, changes and goes with it, and nothing is sent back", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    google.edit("byhand1", { ...byHand, location: "Room 5", creator: { email: ada.email }, attendees: [{ email: ada.email }, { email: "guest@example.org" }] });
    await sync();
    await sync();
    const [event] = await all(tx);
    expect(event).toMatchObject({ title: "Lunch", place: "Room 5", startsAt: new Date("2099-03-17T16:00:00Z"), createdBy: "Ada Zq" });
    expect(event!.guests.map((g) => g.key)).toEqual(expect.arrayContaining([`person:${ada.id}`, "email:guest@example.org"]));

    google.edit("byhand1", { summary: "Late lunch", start: at("2099-03-18T13:00:00-04:00"), end: at("2099-03-18T14:00:00-04:00"), attendees: [{ email: ada.email }] });
    await sync();
    expect(await shown(tx)).toEqual(["Late lunch 03-18"]);
    expect((await all(tx))[0]!.guests).toHaveLength(1);

    google.edit("byhand1", { status: "cancelled" });
    await sync();
    expect(await all(tx)).toEqual([]);
    expect(writes(google)).toEqual([]);
  });
});

test("changing or deleting an event made on Google in the app changes that same event there, keeping its color", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    google.edit("byhand1", { ...byHand, colorId: "5" });
    await sync();
    const [event] = await all(tx);
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], { title: "Brunch" }), { id: event!.id, on: event!.on, scope: "one" });
    await sync();
    expect(google.live()).toEqual([expect.objectContaining({ id: "byhand1", summary: "Brunch", colorId: "5", attendees: [{ email: ada.email }] })]);
    await sync();
    expect(writes(google)).toEqual(["PUT event all"]);
    await deleteAdminEvent(tx, { id: event!.id, on: event!.on, scope: "one" });
    await sync();
    await sync();
    expect(google.live()).toEqual([]);
    expect(await all(tx)).toEqual([]);
  });
});

test("the later change wins, and an answer to an invitation is no change", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    const { id } = (await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], { description: "a <b>bold</b> plan" }))) as { id: string };
    const target = { id, on: "2099-03-17", scope: "one" as const };
    const googleId = adminEventGoogleId(id);
    await sync();

    // An edit waiting in the app isn't undone by a reply that comes after it.
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], { title: "Newer here", description: "a <b>bold</b> plan" }), target);
    google.edit(googleId, { attendees: [{ email: ada.email, responseStatus: "accepted" }] });
    await sync();
    expect(google.live()[0]).toMatchObject({ summary: "Newer here", attendees: [{ email: ada.email, responseStatus: "accepted" }] });

    // Changed on Google after the app: Google's stays, and what wasn't changed is as it was typed.
    google.edit(googleId, { summary: "Newer there" });
    await sync();
    expect(await getAdminEvent(tx, id)).toMatchObject({ title: "Newer there", description: "a <b>bold</b> plan" });

    // Changed in the app after Google.
    google.edit(googleId, { summary: "Older there" });
    await saveAdminEvent(tx, ada.id, input([{ profileId: ada.id }], { title: "Last" }), target);
    await tx`update public.admin_events set updated_at = now() + interval '1 hour' where id = ${id}`;
    await sync();
    expect(await getAdminEvent(tx, id)).toMatchObject({ title: "Last" });
    expect(google.live()[0]).toMatchObject({ summary: "Last" });
  });
});

test("taking one of a group's people off on Google leaves the others, and joining a group isn't undone by a reply", async () => {
  await scene(async (tx, google, sync) => {
    const [ada, tess, tom] = [await person(tx, "Ada"), await person(tx, "Tess", ["tech"]), await person(tx, "Tom", ["tech"])];
    const [group] = await tx<{ id: string }[]>`select id from public.inbox_groups where team = 'tech'`;
    const { id } = (await saveAdminEvent(tx, ada.id, input([{ groupId: group!.id }]))) as { id: string };
    const googleId = adminEventGoogleId(id);
    await sync();

    const una = await person(tx, "Una", ["tech"]);
    google.edit(googleId, { attendees: google.events.get(googleId)!.attendees!.map((a) => ({ ...a, responseStatus: "accepted" })) });
    await sync();
    const event = (await getAdminEvent(tx, id))!;
    expect(event.guests.map((g) => g.kind)).toEqual(["group"]);
    expect(google.events.get(googleId)!.attendees!.map((a) => a.email)).toContain(una.email);

    google.edit(googleId, { attendees: google.events.get(googleId)!.attendees!.filter((a) => a.email !== tess.email) });
    await sync();
    const keys = (await getAdminEvent(tx, id))!.guests.map((g) => g.key);
    expect(keys).toEqual(expect.arrayContaining([`person:${tom.id}`, `person:${una.id}`]));
    expect(keys).not.toContain(`person:${tess.id}`);
    expect(keys).not.toContain(`group:${group!.id}`);
  });
});

test("a repeating event from Google repeats in the app, with dates changed, answered or removed there", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    google.edit("weekly1", { ...byHand, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"] });
    // Before its event in the list, as Google may give them.
    google.edit("weekly1_20990324T160000Z", { ...byHand, status: "confirmed", recurringEventId: "weekly1", originalStartTime: at("2099-03-24T12:00:00-04:00"), summary: "Picnic", start: at("2099-03-25T12:00:00-04:00"), end: at("2099-03-25T13:00:00-04:00") });
    google.edit("weekly1_20990331T160000Z", { status: "cancelled", recurringEventId: "weekly1", originalStartTime: at("2099-03-31T12:00:00-04:00") });
    google.edit("weekly1_20990407T160000Z", { ...byHand, status: "confirmed", recurringEventId: "weekly1", originalStartTime: at("2099-04-07T12:00:00-04:00"), start: at("2099-04-07T12:00:00-04:00"), end: at("2099-04-07T13:00:00-04:00") });
    await sync();
    expect(await shown(tx)).toEqual(["Lunch 03-17", "Picnic 03-25", "Lunch 04-07", "Lunch 04-14"]);
    const [weekly, picnic] = await all(tx);
    expect(weekly).toMatchObject({ repeat: "weekly" });

    // Sending the whole event leaves the date changed on Google out of what's removed.
    await saveAdminEvent(tx, ada.id, input([], { title: "Lunches", startsAt: new Date("2099-03-17T16:00:00Z"), endsAt: new Date("2099-03-17T17:00:00Z"), repeat: "weekly" }), { id: weekly!.id, on: "2099-03-17", scope: "all" });
    await sync();
    expect(google.events.get("weekly1")).toMatchObject({ summary: "Lunches", recurrence: ["RRULE:FREQ=WEEKLY", "EXDATE;TZID=America/Toronto:20990331T120000"] });

    // The date of its own is still that date there.
    await saveAdminEvent(tx, ada.id, input([], { title: "Big picnic" }), { id: picnic!.id, on: picnic!.on, scope: "one" });
    await sync();
    expect(google.events.get("weekly1_20990324T160000Z")).toMatchObject({ summary: "Big picnic" });

    google.edit("weekly1", { status: "cancelled" });
    await sync();
    expect(await shown(tx)).toEqual([]);
  });
});

test("a repeating event moved on Google keeps the dates Google still has out", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    const { id } = (await saveAdminEvent(tx, ada.id, input([], { repeat: "weekly" }))) as { id: string };
    const googleId = adminEventGoogleId(id);
    await sync();
    google.dates.set(googleId, [{ id: `${googleId}_20990325T140000Z`, status: "cancelled" }]);
    google.edit(googleId, { start: at("2099-03-18T10:00:00-04:00"), end: at("2099-03-18T11:00:00-04:00"), recurrence: ["RRULE:FREQ=WEEKLY;UNTIL=20990409T035959Z;BYDAY=WE"] });
    await sync();
    expect(await shown(tx)).toEqual(["Planning 03-18", "Planning 04-01", "Planning 04-08"]);
    expect(await getAdminEvent(tx, id)).toMatchObject({ repeatUntil: "2099-04-08" });
  });
});

test("a rule the app can't hold shows date by date, and follows Google", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    const soon = (days: number, hour: string) => `${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T${hour}:00:00Z`;
    const date = (days: number, over = {}) => {
      const [start, end] = [soon(days, "16"), soon(days, "17")];
      return { id: `days1_${start.replace(/[-:]/g, "")}`, summary: "Stand-up", recurringEventId: "days1", originalStartTime: at(start), start: at(start), end: at(end), updated: new Date().toISOString(), ...over };
    };
    const list = async () => (await listAdminEvents(tx, { from: new Date(), to: new Date(Date.now() + 30 * 86_400_000) })).map((e) => e.title);
    google.dates.set("days1", [date(2), date(4), date(9)]);
    google.edit("days1", { ...byHand, summary: "Stand-up", recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE"] });
    await sync();
    expect(await list()).toEqual(["Stand-up", "Stand-up", "Stand-up"]);

    google.dates.set("days1", [date(2), date(4, { summary: "Retro" })]);
    google.edit(date(4).id, { ...date(4), summary: "Retro" });
    await sync();
    expect(await list()).toEqual(["Stand-up", "Retro"]);

    // Made to repeat in the app, a date becomes an event of its own.
    const [first] = await listAdminEvents(tx, { from: new Date(), to: new Date(Date.now() + 3 * 86_400_000) });
    google.edit(date(2).id, date(2));
    await saveAdminEvent(tx, ada.id, input([], { title: "Own", repeat: "weekly" }), { id: first!.id, on: first!.on, scope: "one" });
    await sync();
    expect(google.events.get(date(2).id)).toMatchObject({ status: "cancelled" });
    expect(google.events.get(adminEventGoogleId(first!.id))).toMatchObject({ summary: "Own", recurrence: ["RRULE:FREQ=WEEKLY"] });

    google.dates.set("days1", []);
    google.edit("days1", { status: "cancelled" });
    await sync();
    expect(await list()).toEqual([]);
  });
});

test("all-day events keep their dates both ways", async () => {
  await scene(async (tx, google, sync) => {
    const ada = await person(tx, "Ada");
    google.edit("days", { summary: "Retreat", start: { date: "2099-03-17" }, end: { date: "2099-03-20" } });
    await sync();
    const [event] = await all(tx);
    expect(event).toMatchObject({ allDay: true, on: "2099-03-17", endsAt: new Date("2099-03-20T04:00:00Z") });
    await saveAdminEvent(tx, ada.id, input([], { title: "Longer", allDay: true, startsAt: event!.startsAt, endsAt: new Date("2099-03-21T04:00:00Z") }), { id: event!.id, on: event!.on, scope: "one" });
    await sync();
    expect(google.live()[0]).toMatchObject({ summary: "Longer", start: { date: "2099-03-17" }, end: { date: "2099-03-21" } });
  });
});

test("Google forgetting where it left off starts over without doubling, and a read that fails is tried again", async () => {
  await scene(async (tx, google, sync) => {
    google.edit("byhand1", byHand);
    await sync();
    google.state.forgets = true;
    await sync();
    expect(await shown(tx)).toEqual(["Lunch 03-17"]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    google.edit("bad", { ...byHand, summary: "Bad\u0000" });
    google.edit("good", { ...byHand, summary: "Good" });
    await sync();
    expect(await shown(tx)).toEqual(expect.arrayContaining(["Lunch 03-17", "Good 03-17"]));
    google.edit("bad", { summary: "Mended" });
    await sync();
    expect(await shown(tx)).toHaveLength(3);
    expect(await tx`select read_failures as failures, reading_until from public.app_calendars`).toEqual([{ failures: 0, reading_until: null }]);
  });
});
