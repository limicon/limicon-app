import { describe, expect, test } from "vitest";

import { canRedo, canUndo, HISTORY_LIMIT, preview, record, redo, settle, startHistory, undo } from "./history";

describe("history", () => {
  test("undo and redo step through recorded changes", () => {
    let h = startHistory("a");
    h = record(h, "b");
    h = record(h, "c");
    h = undo(h);
    expect(h.present).toBe("b");
    h = undo(h);
    expect(h.present).toBe("a");
    expect(canUndo(h)).toBe(false);
    h = redo(h);
    expect(h.present).toBe("b");
    expect(canRedo(h)).toBe(true);
  });

  test("a new change after undoing drops what could have been redone", () => {
    let h = record(record(startHistory("a"), "b"), "c");
    h = record(undo(h), "d");
    expect(h.present).toBe("d");
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present).toBe("b");
  });

  test("a gesture's changes undo together", () => {
    let h = record(startHistory(0), 1);
    for (const n of [2, 3, 4, 5]) h = preview(h, n);
    expect(h.present).toBe(5);
    h = settle(h);
    expect(undo(h).present).toBe(1);
    expect(undo(undo(h)).present).toBe(0);
  });

  test("undo in the middle of a gesture takes the whole gesture back", () => {
    let h = preview(preview(startHistory("a"), "ab"), "abc");
    expect(canUndo(h)).toBe(true);
    h = undo(h);
    expect(h.present).toBe("a");
    expect(redo(h).present).toBe("abc");
  });

  test("a gesture that ends where it began isn't a step", () => {
    const start = startHistory({ x: 1 });
    const same = start.present;
    const h = settle(preview(preview(start, { x: 2 }), same));
    expect(h.past).toHaveLength(0);
  });

  test("keeps only the latest steps", () => {
    let h = startHistory(0);
    for (let n = 1; n <= HISTORY_LIMIT + 20; n++) h = record(h, n);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toBe(20);
  });
});
