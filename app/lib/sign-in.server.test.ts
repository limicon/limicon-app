import { expect, test } from "vitest";

import { signedInByPassword } from "./sign-in.server";

test("a session that began with a password is told apart from an emailed link or Google", () => {
  expect(signedInByPassword({ amr: [{ method: "password", timestamp: 1 }] })).toBe(true);
  expect(signedInByPassword({ amr: ["password"] })).toBe(true);
  for (const amr of [undefined, null, [], [null], "password", [{ method: "otp", timestamp: 1 }], [{ method: "oauth", timestamp: 1 }]]) {
    expect(signedInByPassword({ amr }), JSON.stringify(amr)).toBe(false);
  }
});
