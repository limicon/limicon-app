import { expect, test } from "vitest";

import { limiconInSession } from "./liminal";

test("Limicon is in session from its first day to its last, inclusive", () => {
  const edition = { firstDay: "2027-03-07", lastDay: "2027-04-03" };
  expect(limiconInSession(edition, "2027-03-06")).toBe(false);
  expect(limiconInSession(edition, "2027-03-07")).toBe(true);
  expect(limiconInSession(edition, "2027-04-03")).toBe(true);
  expect(limiconInSession(edition, "2027-04-04")).toBe(false);
  expect(limiconInSession({ firstDay: "2027-03-07", lastDay: null }, "2027-03-10")).toBe(false);
  expect(limiconInSession(null, "2027-03-10")).toBe(false);
});
