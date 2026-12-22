import { describe, expect, test } from "vitest";

import { googleAdminEvent, occurrences, type AdminEvent, type EventRule } from "./admin-events";
import { attendeeEmails, instanceDay, masterOf, plainText, readGoogleEvent, readRecurrence, snapshotOf, type GoogleItem } from "./admin-event-google";

const ZONE = "America/Toronto";
const base: AdminEvent & EventRule = {
  id: "3f2a0000-0000-4000-8000-000000000001", on: "2027-03-17", title: "Planning", startsAt: new Date("2027-03-17T13:00:00Z"), endsAt: new Date("2027-03-17T14:00:00Z"), timeZone: ZONE,
  repeat: null, repeatUntil: null, skipped: [], allDay: false, meetingLink: null, place: null, description: null, createdBy: null, guests: [],
};
const sent = (over: Partial<AdminEvent & EventRule> = {}) => googleAdminEvent({ ...base, ...over }, ["a@example.org"], "https://app.example.org");
const back = (over: Partial<AdminEvent & EventRule> = {}) => readGoogleEvent(sent(over), ZONE);

describe("what the app sends reads back the same", () => {
  const parts = (e: Partial<AdminEvent & EventRule>) => {
    const { title, startsAt, endsAt, timeZone, allDay, meetingLink, place, description } = { ...base, ...e };
    return { title, startsAt, endsAt, timeZone, allDay, meetingLink, place, description };
  };
  test.each<[string, Partial<AdminEvent & EventRule>]>([
    ["plain", {}],
    ["with a link and a description", { meetingLink: "https://zoom.us/j/1", description: "Agenda\n\n1. Hello" }],
    ["with a link only", { meetingLink: "https://zoom.us/j/1" }],
    ["with a place and a link", { meetingLink: "https://zoom.us/j/1", place: "Room 5" }],
    ["with a place only", { place: "Room 5", description: "Bring lunch" }],
    ["all day", { allDay: true, startsAt: new Date("2027-03-13T05:00:00Z"), endsAt: new Date("2027-03-16T04:00:00Z") }],
  ])("%s", (_, over) => expect(back(over)).toEqual(parts(over)));

  test.each<[string, Partial<EventRule>]>([
    ["every day", { repeat: "daily" }],
    ["every week until a day", { repeat: "weekly", repeatUntil: "2027-06-02" }],
    ["late in the day until a day", { repeat: "weekly", repeatUntil: "2027-06-02", startsAt: new Date("2027-03-18T03:30:00Z"), endsAt: new Date("2027-03-18T04:30:00Z") }],
    ["every two weeks without a date", { repeat: "biweekly", skipped: ["2027-03-31"] }],
    ["every month", { repeat: "monthly", repeatUntil: "2027-12-31" }],
    ["all day", { repeat: "weekly", allDay: true, startsAt: new Date("2027-03-17T04:00:00Z"), endsAt: new Date("2027-03-18T04:00:00Z"), repeatUntil: "2027-06-02", skipped: ["2027-03-24"] }],
  ])("repeating %s", (_, over) => {
    const rule = { ...base, ...over };
    expect(readRecurrence(sent(over).recurrence, rule.startsAt, ZONE)).toEqual({ repeat: rule.repeat, repeatUntil: rule.repeatUntil, skipped: rule.skipped });
  });
});

describe("rules from Google", () => {
  const start = new Date("2027-03-17T13:00:00Z");
  const read = (...lines: string[]) => readRecurrence(lines, start, ZONE);
  test("the ways its menu writes the app's own", () => {
    expect(read("RRULE:FREQ=WEEKLY;WKST=SU;BYDAY=WE")).toMatchObject({ repeat: "weekly", repeatUntil: null });
    expect(read("RRULE:FREQ=WEEKLY;WKST=MO;INTERVAL=2;BYDAY=WE;COUNT=3")).toMatchObject({ repeat: "biweekly", repeatUntil: "2027-04-14" });
    expect(read("RRULE:FREQ=MONTHLY;BYDAY=3WE")).toMatchObject({ repeat: "monthly" });
    // The end of March 23 in Toronto, as "this and following" leaves the earlier dates.
    expect(read("RRULE:FREQ=DAILY;UNTIL=20270324T035959Z")).toMatchObject({ repeatUntil: "2027-03-23" });
    // Before that day's date starts, so it isn't one of them.
    expect(read("RRULE:FREQ=DAILY;UNTIL=20270324T120000Z")).toMatchObject({ repeatUntil: "2027-03-23" });
    expect(read("RRULE:FREQ=DAILY", "EXDATE;TZID=America/Toronto:20270318T090000,20270319T090000", "EXDATE:20270320T130000Z")).toMatchObject({ skipped: ["2027-03-18", "2027-03-19", "2027-03-20"] });
  });
  test("ones the app can't hold", () => {
    for (const line of ["RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "RRULE:FREQ=MONTHLY", "RRULE:FREQ=MONTHLY;BYMONTHDAY=17", "RRULE:FREQ=MONTHLY;BYDAY=-1WE", "RRULE:FREQ=YEARLY", "RRULE:FREQ=WEEKLY;INTERVAL=3"]) expect(read(line), line).toBeNull();
    expect(read("RRULE:FREQ=DAILY", "RDATE:20270401T130000Z")).toBeNull();
  });
});

test("an event made by hand is read with Google's own Meet link, HTML and missing title", () => {
  const item: GoogleItem = {
    id: "abc123", start: { dateTime: "2027-03-17T09:00:00-04:00", timeZone: ZONE }, end: { dateTime: "2027-03-17T09:00:00-04:00", timeZone: ZONE },
    location: "Library, 2nd floor", hangoutLink: "https://meet.google.com/abc-defg-hij",
    description: '<p>Agenda &amp; notes</p><ul><li>One</li><li><a href="https://example.org/doc">the doc</a></li></ul>1 &lt; 2',
  };
  expect(readGoogleEvent(item, "UTC")).toEqual({
    title: "(No title)", startsAt: new Date("2027-03-17T13:00:00Z"), endsAt: new Date("2027-03-17T13:05:00Z"), timeZone: ZONE, allDay: false,
    meetingLink: "https://meet.google.com/abc-defg-hij", place: "Library, 2nd floor", description: "Agenda & notes\n- One\n- the doc (https://example.org/doc)\n1 < 2",
  });
  expect(readGoogleEvent({ id: "x" }, "UTC")).toBeNull();
  expect(plainText("a < b & c > d")).toBe("a < b & c > d");
});

test("answers to an invitation don't count as a change, and rooms and calendars aren't guests", () => {
  const item = sent() as GoogleItem;
  const answered = { ...item, updated: "2027-01-01T00:00:00Z", attendees: [{ email: "A@example.org", responseStatus: "accepted" }, { email: "room@resource.calendar.google.com", resource: true }, { email: "x@group.calendar.google.com" }] };
  expect(snapshotOf(answered, ZONE)).toEqual(snapshotOf(item, ZONE));
  expect(attendeeEmails(answered)).toEqual(["a@example.org"]);
  // Google gives the same time with an offset.
  expect(snapshotOf({ ...item, start: { dateTime: "2027-03-17T09:00:00-04:00", timeZone: ZONE } }, ZONE)).toEqual(snapshotOf(item, ZONE));
  expect(snapshotOf({ ...item, location: "Room 5" }, ZONE)).not.toEqual(snapshotOf(item, ZONE));
});

test("one date of a repeating event is told by its id", () => {
  expect(masterOf("abc_20270317T130000Z")).toBe("abc");
  expect(masterOf("abc_R20270317T130000_20270324")).toBe("abc_R20270317T130000");
  expect(masterOf("abc_R20270317T130000")).toBeNull();
  expect(instanceDay({ id: "abc_20270318T013000Z" }, ZONE)).toBe("2027-03-17");
  expect(instanceDay({ id: "abc_20270318" }, ZONE)).toBe("2027-03-18");
});

test("dates changed on their own on Google aren't sent as removed", () => {
  const rule = { ...base, repeat: "weekly" as const, skipped: ["2027-03-24", "2027-03-31"] };
  expect(googleAdminEvent(rule, [], "https://app.example.org", { googleId: "abc", apart: ["2027-03-24"] })).toMatchObject({ id: "abc", recurrence: ["RRULE:FREQ=WEEKLY", "EXDATE;TZID=America/Toronto:20270331T090000"] });
});

test("an all-day event that repeats covers whole days when the clocks change", () => {
  const rule = { ...base, allDay: true, repeat: "weekly" as const, startsAt: new Date("2027-03-07T05:00:00Z"), endsAt: new Date("2027-03-08T05:00:00Z") };
  expect(occurrences(rule, { from: new Date("2027-03-13T00:00:00Z"), to: new Date("2027-03-16T00:00:00Z") })).toEqual([{ on: "2027-03-14", startsAt: new Date("2027-03-14T05:00:00Z"), endsAt: new Date("2027-03-15T04:00:00Z") }]);
});
