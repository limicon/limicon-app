import { describe, expect, test } from "vitest";

import { canRegister, landingPath, membershipStatus } from "./membership";

test("sign-in lands members in the Members area, deactivated accounts on why, and everyone else on registration", () => {
  expect(landingPath("member")).toBe("/members");
  expect(landingPath("needs-ticket")).toBe("/tickets");
  expect(landingPath("deactivated")).toBe("/members-only");
});

test("while registration is closed, Register works only for admins and ticket holders", () => {
  for (const status of ["signed-out", "needs-ticket", "deactivated"] as const) {
    expect(canRegister(status, false)).toBe(false);
    expect(canRegister(status, true)).toBe(true);
  }
  expect(canRegister("member", false)).toBe(true);
});

describe("membershipStatus", () => {
  test("a visitor is signed out, whatever else is true", () => {
    expect(membershipStatus({ signedIn: false, hasTicket: true, isAdmin: true })).toBe("signed-out");
  });

  test("an account without a ticket needs one", () => {
    expect(membershipStatus({ signedIn: true, hasTicket: false, isAdmin: false })).toBe("needs-ticket");
  });

  test("a ticket holder is a member", () => {
    expect(membershipStatus({ signedIn: true, hasTicket: true, isAdmin: false })).toBe("member");
  });

  test("an admin is a member without a ticket", () => {
    expect(membershipStatus({ signedIn: true, hasTicket: false, isAdmin: true })).toBe("member");
  });

  test("a deactivated account opens nothing, even with a ticket", () => {
    expect(membershipStatus({ signedIn: true, hasTicket: true, isAdmin: false, deactivated: true })).toBe("deactivated");
  });
});
