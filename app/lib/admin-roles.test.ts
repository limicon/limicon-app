import { expect, test } from "vitest";

import { readTeams } from "./admin-roles";

function form(...fields: [string, string][]) {
  const f = new FormData();
  for (const [name, value] of fields) f.append(name, value);
  return f;
}

test("ticked teams are read, and a form without the boxes isn't taken for one with none ticked", () => {
  expect(readTeams(form(["team", "tech"]))).toBeUndefined();
  expect(readTeams(form(["teams", "1"]))).toEqual([]);
  expect(readTeams(form(["teams", "1"], ["team", "tech"], ["team", "sales"], ["team", "organizing"]))).toEqual(["organizing", "tech"]);
});
