import { expect, test } from "vitest";

import { isUuid } from "./uuid";

test("takes only what Postgres reads as an id, so a made-up address is not found rather than an error", () => {
  const id = crypto.randomUUID();
  expect([id, id.toUpperCase()].map(isUuid)).toEqual([true, true]);
  for (const other of ["-".repeat(36), id.replaceAll("-", "a"), `${id} `, `${id}\n`, id.slice(1), "", null, undefined, 7, [id]]) expect(isUuid(other)).toBe(false);
});
