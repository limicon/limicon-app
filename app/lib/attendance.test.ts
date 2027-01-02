import { describe, expect, test } from "vitest";

import { attendanceOpen, joinPath, joinReturnCookie, joinSessionId, joinUrl, readJoinReturnCookie } from "./attendance";

const ID = "0f8e2a3c-1b2d-4e5f-8a9b-0c1d2e3f4a5b";

describe("Join links", () => {
  test("go through the app", () => {
    expect(joinPath(ID)).toBe(`/members/schedule/${ID}/join`);
    expect(joinUrl("https://app.example.org/", ID)).toBe(`https://app.example.org/members/schedule/${ID}/join`);
  });

  test("who came can be ticked off once the session starts", () => {
    const startsAt = new Date("2027-03-14T17:00:00Z");
    expect(attendanceOpen({ startsAt }, Date.parse("2027-03-14T16:59:59Z"))).toBe(false);
    expect(attendanceOpen({ startsAt }, Date.parse("2027-03-14T17:00:00Z"))).toBe(true);
    expect(attendanceOpen({ startsAt: startsAt.toISOString() }, Date.parse("2027-03-15T00:00:00Z"))).toBe(true);
  });
});

describe("coming back to a Join link after signing in", () => {
  test("accepts only a session id", () => {
    expect(joinSessionId(ID.toUpperCase())).toBe(ID);
    expect(joinSessionId("https://evil.example")).toBeNull();
    expect(joinSessionId(`${ID}/../x`)).toBeNull();
    expect(joinSessionId(null)).toBeNull();
  });

  test("round-trips through the cookie, and clears it", () => {
    const set = joinReturnCookie(ID);
    expect(set).toContain("Max-Age=3600");
    expect(readJoinReturnCookie(`a=1; ${set.split(";")[0]}; b=2`)).toBe(ID);
    expect(joinReturnCookie(null)).toContain("Max-Age=0");
    expect(readJoinReturnCookie("join_return=; a=1")).toBeNull();
    expect(readJoinReturnCookie(null)).toBeNull();
  });
});
