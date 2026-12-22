import { describe, expect, test } from "vitest";

import { chosenWindow, noticeKey, overlapQuery } from "./session-overlap";

const time = { date: "2027-03-17", start: "12:00", lengthMinutes: "90", timeZone: "America/Toronto" };

describe("chosenWindow", () => {
  test("runs from the start, in the host's zone, for the length", () => {
    expect(chosenWindow(time)).toEqual({ startsAt: new Date("2027-03-17T16:00:00Z"), endsAt: new Date("2027-03-17T17:30:00Z") });
  });
  test("takes a session with no length yet as an hour", () => {
    expect(chosenWindow({ ...time, lengthMinutes: "" })!.endsAt).toEqual(new Date("2027-03-17T17:00:00Z"));
  });
  test("waits for a whole, real date and time", () => {
    expect(chosenWindow({ ...time, date: "" })).toBeNull();
    expect(chosenWindow({ ...time, start: "" })).toBeNull();
    // A date box reads 0002 while a year is being typed.
    expect(chosenWindow({ ...time, date: "0002-03-17" })).toBeNull();
    expect(chosenWindow({ ...time, timeZone: "Nowhere/Else" })).toBeNull();
    // Clocks skip this hour.
    expect(chosenWindow({ ...time, date: "2027-03-14", start: "02:30" })).toBeNull();
  });
});

test("overlapQuery asks about a whole time, leaving out the session being edited", () => {
  expect(overlapQuery({ ...time, start: "" }, null)).toBeNull();
  expect(new URLSearchParams(overlapQuery(time, "abc")!).get("session")).toBe("abc");
});

test("noticeKey changes with the time and with what overlaps it, but not with their order", () => {
  const at = new Date("2027-03-17T16:00:00Z");
  expect(noticeKey(at, [{ id: "b" }, { id: "a" }])).toBe(noticeKey(at, [{ id: "a" }, { id: "b" }]));
  expect(noticeKey(at, [{ id: "a" }])).not.toBe(noticeKey(at, [{ id: "a" }, { id: "b" }]));
  expect(noticeKey(at, [{ id: "a" }])).not.toBe(noticeKey(new Date("2027-03-17T17:00:00Z"), [{ id: "a" }]));
});
