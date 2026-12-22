import { describe, expect, test } from "vitest";

import { hasPassed, moveItem } from "./reorder";

describe("moveItem", () => {
  test("moves an item either way, and holds it within the list", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b", "c"], 1, 9)).toEqual(["a", "c", "b"]);
    expect(moveItem(["a", "b", "c"], 1, -4)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b"], 5, 0)).toEqual(["a", "b"]);
  });
});

describe("hasPassed", () => {
  const box = { left: 100, top: 50, width: 80, height: 20 };
  test("waits for the middle of a keyword, whichever way it's crossed", () => {
    expect(hasPassed("row", 0, 1, { x: 130, y: 60 }, box)).toBe(false);
    expect(hasPassed("row", 0, 1, { x: 150, y: 60 }, box)).toBe(true);
    expect(hasPassed("row", 2, 1, { x: 150, y: 60 }, box)).toBe(false);
    expect(hasPassed("row", 2, 1, { x: 130, y: 60 }, box)).toBe(true);
  });
  test("goes by height in a column", () => {
    expect(hasPassed("column", 0, 1, { x: 0, y: 55 }, box)).toBe(false);
    expect(hasPassed("column", 0, 1, { x: 0, y: 65 }, box)).toBe(true);
  });
});
