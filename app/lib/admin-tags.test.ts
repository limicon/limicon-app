import { describe, expect, test } from "vitest";

import { matchAdmins } from "./admin-tags";

const admins = [
  { id: "a", name: "Lauren Lyman" },
  { id: "b", name: "José Álvarez" },
  { id: "c", name: "Mae Lin-Park" },
];

describe("matchAdmins", () => {
  test("suggests admins whose name or any part of it starts with what was typed", () => {
    expect(matchAdmins(admins, "la").map((a) => a.id)).toEqual(["a"]);
    expect(matchAdmins(admins, "ly").map((a) => a.id)).toEqual(["a"]);
    expect(matchAdmins(admins, "park").map((a) => a.id)).toEqual(["c"]);
    expect(matchAdmins(admins, "lin").map((a) => a.id)).toEqual(["c"]);
  });

  test("ignores case, accents and a leading @", () => {
    expect(matchAdmins(admins, "@ALV").map((a) => a.id)).toEqual(["b"]);
    expect(matchAdmins(admins, "jose").map((a) => a.id)).toEqual(["b"]);
  });

  test("leaves out admins already chosen", () => {
    expect(matchAdmins(admins, "l", ["a"]).map((a) => a.id)).toEqual(["c"]);
    expect(matchAdmins(admins, "", ["a"]).map((a) => a.id)).toEqual(["b", "c"]);
  });
});
