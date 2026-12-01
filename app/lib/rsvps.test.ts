import { describe, expect, test } from "vitest";

import { bccMailto, canJoinNow } from "./rsvps";

describe("canJoinNow", () => {
  const session = { startsAt: new Date("2027-03-17T16:00:00Z"), endsAt: new Date("2027-03-17T17:00:00Z") };
  test.each([
    ["2027-03-17T15:44:59Z", false],
    ["2027-03-17T15:45:00Z", true],
    ["2027-03-17T16:30:00Z", true],
    ["2027-03-17T17:00:00Z", false],
  ])("at %s is %s", (at, expected) => {
    expect(canJoinNow(session, Date.parse(at))).toBe(expected);
  });
});

describe("bccMailto", () => {
  test("puts everyone in BCC, and escapes addresses and the subject", () => {
    expect(bccMailto(["ada+limicon@example.org", "o&k@example.org"], "Tea & talk")).toBe(
      "mailto:?bcc=ada%2Blimicon@example.org,o%26k@example.org&subject=Tea%20%26%20talk",
    );
  });

  test("gives up rather than risk an email app cutting people off", () => {
    const many = Array.from({ length: 100 }, (_, i) => `member-number-${i}@example.org`);
    expect(bccMailto(many, "Hello")).toBeNull();
  });
});
