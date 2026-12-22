import { describe, expect, test } from "vitest";

import { checkEvent, clashesWith, daysOf, durationLabel, googleAdminEvent, happensOn, inZone, lastEnd, matchGuests, moveRule, occurrences, onDay, overlaps, readLink, repeatLabel, wholeDays, type EventGuest, type EventRule } from "./admin-events";

const ID = "3f2a0000-0000-4000-8000-000000000001";
const form = (fields: Record<string, string>, guests: string[] = []) => {
  const data = new FormData();
  for (const [key, value] of Object.entries({ title: "Planning", date: "2027-03-17", time: "09:30", minutes: "45", zone: "America/Toronto", ...fields })) data.append(key, value);
  for (const guest of guests) data.append("guest", guest);
  return data;
};

describe("checkEvent", () => {
  test("reads the time in the zone the form showed, and each kind of guest once", () => {
    const checked = checkEvent(form({ meetingLink: "zoom.us/j/123", description: " Agenda " }, [`person:${ID}`, `group:${ID}`, "email:Guest@Example.org", `person:${ID}`]));
    expect(checked).toEqual({
      ok: true,
      event: {
        title: "Planning", startsAt: new Date("2027-03-17T13:30:00Z"), endsAt: new Date("2027-03-17T14:15:00Z"), timeZone: "America/Toronto",
        meetingLink: "https://zoom.us/j/123", allDay: false, place: null, description: "Agenda", guests: [{ profileId: ID }, { groupId: ID }, { email: "guest@example.org" }], repeat: null, repeatUntil: null,
      },
    });
  });

  test("says what's wrong with each field", () => {
    const problems = (fields: Record<string, string>, guests?: string[]) => {
      const checked = checkEvent(form(fields, guests));
      return checked.ok ? [] : Object.keys(checked.errors);
    };
    expect(problems({ title: " " })).toEqual(["title"]);
    expect(problems({ date: "" })).toEqual(["when"]);
    expect(problems({ date: "2027-02-31x" })).toEqual(["when"]);
    expect(problems({ minutes: "0" })).toEqual(["when"]);
    // The clocks go forward that night.
    expect(problems({ date: "2027-03-14", time: "02:30" })).toEqual(["when"]);
    expect(problems({ meetingLink: "javascript:alert(1)" })).toEqual(["meetingLink"]);
    expect(problems({}, ["person:nobody"])).toEqual(["guests"]);
    expect(problems({ repeat: "weekly", until: "2027-03-16" })).toEqual(["repeat"]);
    expect(problems({ repeat: "weekly", until: "2027-03-17" })).toEqual([]);
    // A last day means nothing on an event that happens once.
    expect(problems({ until: "2020-01-01" })).toEqual([]);
  });
});

test("an all-day event runs to the end of its last day, on the same dates in another zone", () => {
  const read = (over: Record<string, string>) => checkEvent(form({ allDay: "on", date: "2027-03-13", lastDay: "2027-03-14", ...over }));
  const checked = read({ place: " Room  5 " });
  if (!checked.ok) throw new Error("not read");
  expect(checked.event).toMatchObject({ allDay: true, place: "Room 5", startsAt: new Date("2027-03-13T05:00:00Z"), endsAt: new Date("2027-03-15T04:00:00Z") });
  expect(inZone(checked.event, "Asia/Tokyo")).toMatchObject({ timeZone: "Asia/Tokyo", startsAt: new Date("2027-03-12T15:00:00Z"), endsAt: new Date("2027-03-14T15:00:00Z") });
  expect(wholeDays({ on: "2027-03-13", ...checked.event })).toEqual({ first: "2027-03-13", last: "2027-03-14" });
  expect(read({ lastDay: "2027-03-12" })).toMatchObject({ ok: false, errors: { when: "The last day is before the first." } });
  expect(read({ lastDay: "2027-09-12" })).toMatchObject({ ok: false });
});

test("links get https:// when they have none, and only web addresses pass", () => {
  expect(readLink("meet.google.com/abc-defg")).toBe("https://meet.google.com/abc-defg");
  expect(readLink("https://zoom.us/j/1?pwd=x")).toBe("https://zoom.us/j/1?pwd=x");
  for (const bad of ["call me", "ftp://x.org", "zoom"]) expect(readLink(bad)).toBeNull();
});

test("typing org team or tech team finds the groups, ahead of people", () => {
  const options: EventGuest[] = [
    { key: "person:1", name: "Orga Teamson", kind: "person" },
    { key: "group:1", name: "Organizing Team", kind: "group", people: 7 },
    { key: "group:2", name: "Tech Team", kind: "group", people: 6 },
  ];
  const keys = (typed: string, chosen: string[] = []) => matchGuests(options, typed, chosen).map((g) => g.key);
  expect(keys("org team")).toEqual(["group:1", "person:1"]);
  expect(keys("Tech team")).toEqual(["group:2"]);
  expect(keys("team org")).toEqual([]);
  expect(keys("team", ["group:1"])).toEqual(["group:2", "person:1"]);
  expect(keys("")).toEqual([]);
});

test("an event past midnight is on both days, and one ending at midnight only on the first", () => {
  const late = { startsAt: "2027-03-18T02:00:00Z", endsAt: "2027-03-18T06:00:00Z" };
  expect(onDay(late, "2027-03-17", "America/Toronto")).toEqual({ start: 1320, end: 1440 });
  expect(onDay(late, "2027-03-18", "America/Toronto")).toEqual({ start: 0, end: 120 });
  expect(daysOf(late, "America/Toronto")).toEqual(["2027-03-17", "2027-03-18"]);
  expect(daysOf({ ...late, endsAt: "2027-03-18T04:00:00Z" }, "America/Toronto")).toEqual(["2027-03-17"]);
});

test("things overlap when they share time, not when one follows the other", () => {
  const at = (from: number, to: number) => ({ startsAt: new Date(from), endsAt: new Date(to) });
  expect(overlaps(at(0, 10), at(5, 15))).toBe(true);
  expect(overlaps(at(0, 10), at(10, 15))).toBe(false);
});

test("lengths read in words", () => {
  expect([15, 60, 90, 120].map(durationLabel)).toEqual(["15 minutes", "1 hour", "1 hour 30 minutes", "2 hours"]);
});

test("Google gets one private event with every guest, who can't change it", () => {
  const event = googleAdminEvent(
    { id: ID, on: "2027-03-17", repeat: null, repeatUntil: null, skipped: [], title: "Planning", startsAt: new Date("2027-03-18T01:00:00Z"), endsAt: new Date("2027-03-18T02:00:00Z"), timeZone: "America/Toronto", meetingLink: "https://zoom.us/j/1", description: "Agenda", createdBy: null, guests: [] },
    ["a@example.org", "b@example.org"],
    "https://app.example.org/",
  );
  expect(event).toMatchObject({
    id: "3f2a0000000040008000000000000001", summary: "Planning", location: "https://zoom.us/j/1", visibility: "private",
    attendees: [{ email: "a@example.org" }, { email: "b@example.org" }], guestsCanModify: false, guestsCanInviteOthers: false,
  });
  expect(event.description).toBe("Join: https://zoom.us/j/1\n\nAgenda");
  expect(event.start).toEqual({ dateTime: "2027-03-17T21:00:00", timeZone: "America/Toronto" });
  expect(event.recurrence).toBeUndefined();
});

/** A rule starting at `time` on `date` in Toronto's clock, an hour long. */
const rule = (first: string, repeat: EventRule["repeat"], over: Partial<EventRule> = {}): EventRule => ({
  startsAt: new Date(first), endsAt: new Date(new Date(first).getTime() + 3_600_000), timeZone: "America/Toronto", repeat, repeatUntil: null, skipped: [], ...over,
});
const dates = (r: EventRule, from: string, to: string) => occurrences(r, { from: new Date(from), to: new Date(to) }).map((o) => o.on);

describe("repeating events", () => {
  test("a weekly one keeps its clock time when the clocks change, until its last day, without the dates taken out", () => {
    // Wednesdays at 9:00 in Toronto, across March 14, 2027.
    const weekly = rule("2027-03-10T14:00:00Z", "weekly", { repeatUntil: "2027-04-07", skipped: ["2027-03-24"] });
    expect(occurrences(weekly, { from: new Date("2027-01-01"), to: new Date("2027-12-31") }).map((o) => o.startsAt.toISOString())).toEqual([
      "2027-03-10T14:00:00.000Z", "2027-03-17T13:00:00.000Z", "2027-03-31T13:00:00.000Z", "2027-04-07T13:00:00.000Z",
    ]);
    expect(dates(weekly, "2027-03-31T13:30:00Z", "2027-04-07T13:00:00Z")).toEqual(["2027-03-31"]);
    expect([happensOn(weekly, "2027-03-17"), happensOn(weekly, "2027-03-24"), happensOn(weekly, "2027-03-18"), happensOn(weekly, "2027-04-14")]).toEqual([true, false, false, false]);
    expect(lastEnd(weekly)).toEqual(new Date("2027-04-07T14:00:00Z"));
    expect(lastEnd(rule("2027-03-10T14:00:00Z", "weekly"))!.getUTCFullYear()).toBe(9999);
    expect(lastEnd(rule("2027-03-10T14:00:00Z", "weekly", { repeatUntil: "2027-03-10", skipped: ["2027-03-10"] }))).toBeNull();
  });

  test("every day, every two weeks, and the same weekday of each month", () => {
    expect(dates(rule("2027-03-10T14:00:00Z", "daily"), "2027-06-01T12:00:00Z", "2027-06-03T23:00:00Z")).toEqual(["2027-06-01", "2027-06-02", "2027-06-03"]);
    expect(dates(rule("2027-03-10T14:00:00Z", "biweekly"), "2027-03-01", "2027-04-10")).toEqual(["2027-03-10", "2027-03-24", "2027-04-07"]);
    // The second Wednesday, far ahead and across a year's end.
    expect(dates(rule("2027-03-10T14:00:00Z", "monthly"), "2027-11-01", "2028-02-15")).toEqual(["2027-11-10", "2027-12-08", "2028-01-12", "2028-02-09"]);
    // A fifth week means the last one.
    expect(dates(rule("2027-03-31T13:00:00Z", "monthly"), "2027-03-01", "2027-07-01")).toEqual(["2027-03-31", "2027-04-28", "2027-05-26", "2027-06-30"]);
    expect([repeatLabel("biweekly", "2027-03-10"), repeatLabel("monthly", "2027-03-10"), repeatLabel("monthly", "2027-03-31")]).toEqual([
      "Every 2 weeks on Wednesday", "Every month on the second Wednesday", "Every month on the last Wednesday",
    ]);
  });

  test("moving one date moves the rest with it, and what was taken out stays out", () => {
    const weekly = rule("2027-03-10T14:00:00Z", "weekly", { repeatUntil: "2027-04-30", skipped: ["2027-03-17", "2027-03-31"] });
    // March 24 goes to Thursday at 10:00 for half an hour.
    const to = { startsAt: new Date("2027-03-25T14:00:00Z"), endsAt: new Date("2027-03-25T14:30:00Z"), repeat: "weekly" as const, repeatUntil: "2027-04-30" };
    expect(moveRule(weekly, "2027-03-24", to, "all")).toMatchObject({ startsAt: new Date("2027-03-11T15:00:00Z"), endsAt: new Date("2027-03-11T15:30:00Z"), skipped: ["2027-03-18", "2027-04-01"] });
    expect(moveRule(weekly, "2027-03-24", to, "later")).toMatchObject({ startsAt: new Date("2027-03-25T14:00:00Z"), skipped: ["2027-04-01"] });
  });

  test("Google is told the rule, the dates taken out and the last day, in the event's zone", () => {
    const event = { id: ID, on: "2027-03-10", title: "Weekly", meetingLink: null, description: null, createdBy: null, guests: [] };
    const recurrence = (r: EventRule) => googleAdminEvent({ ...event, ...r }, [], "https://app.example.org").recurrence;
    expect(recurrence(rule("2027-03-10T14:00:00Z", "weekly", { repeatUntil: "2027-04-07", skipped: ["2027-03-24"] }))).toEqual([
      "RRULE:FREQ=WEEKLY;UNTIL=20270408T030000Z", "EXDATE;TZID=America/Toronto:20270324T090000",
    ]);
    expect(recurrence(rule("2027-03-10T14:00:00Z", "biweekly"))).toEqual(["RRULE:FREQ=WEEKLY;INTERVAL=2"]);
    expect(recurrence(rule("2027-03-10T14:00:00Z", "monthly"))).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=2WE"]);
    expect(recurrence(rule("2027-03-31T13:00:00Z", "monthly"))).toEqual(["RRULE:FREQ=MONTHLY;BYDAY=-1WE"]);
  });
});

test("double booking names what else shares the time, not the thing itself or what follows it", () => {
  const at = (key: string, from: number, to: number) => ({ key, title: key, startsAt: new Date(from), endsAt: new Date(to) });
  const booked = [at("a", 0, 10), at("b", 5, 15), at("c", 10, 20)];
  expect(clashesWith(booked[0]!, booked)).toEqual(["b"]);
  expect(clashesWith(booked[1]!, booked)).toEqual(["a", "c"]);
});
