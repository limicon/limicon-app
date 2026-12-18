import { expect, test } from "vitest";

import { checkGroupName, GROUP_NAME, peopleCount } from "./inbox-groups";

test("a group's name is tidied, has a length, and can't be taken for an address", () => {
  expect(checkGroupName("  Tech   helpers ")).toEqual({ ok: true, name: "Tech helpers" });
  expect(checkGroupName("")).toMatchObject({ ok: false, error: "Give the group a name." });
  expect(checkGroupName("ab")).toMatchObject({ ok: false });
  expect(checkGroupName("me@example.org")).toMatchObject({ ok: false, error: expect.stringContaining("@") });
  expect(checkGroupName("x".repeat(GROUP_NAME.max + 1))).toMatchObject({ ok: false });
  expect([peopleCount(0), peopleCount(1), peopleCount(2)]).toEqual(["0 people", "1 person", "2 people"]);
});
