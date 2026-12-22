import { describe, expect, test } from "vitest";

import { faqLines, faqPlace, groupFaq, moveFaqLine, readFaqOrder, type FaqLine } from "./faq";

const entries = [
  { id: 1, category: "sessions" as const },
  { id: 2, category: "about" as const },
  { id: 3, category: "about" as const },
];
const shown = (lines: FaqLine<{ id: number }>[]) => lines.map((line) => (line.entry ? line.entry.id : line.category));

test("questions keep their order under each headline, empty ones included", () => {
  expect(groupFaq(entries).map((group) => [group.label, group.entries.map((e) => e.id)])).toEqual([
    ["About Limicon", [2, 3]],
    ["Tickets & Proceeds", []],
    ["Data & Privacy", []],
    ["Sessions", [1]],
    ["Get Involved", []],
    ["Accessibility", []],
  ]);
});

describe("moving a question", () => {
  const lines = faqLines(entries);

  test("past a headline puts it under that one", () => {
    expect(shown(lines)).toEqual(["about", 2, 3, "tickets", "data", "sessions", 1, "involved", "accessibility"]);
    const moved = moveFaqLine(lines, 2, 3);
    expect(shown(moved)).toEqual(["about", 2, "tickets", 3, "data", "sessions", 1, "involved", "accessibility"]);
    expect(faqPlace(moved, 3)).toEqual({ category: "tickets", label: "Tickets & Proceeds", place: 1 });
  });

  test("never goes above the first headline", () => {
    const moved = moveFaqLine(lines, 2, 0);
    expect(shown(moved).slice(0, 3)).toEqual(["about", 3, 2]);
    expect(faqPlace(moved, 2)).toMatchObject({ category: "about", place: 2 });
  });
});

describe("the posted order", () => {
  test("is each question's headline and id", () => {
    expect(readFaqOrder(["about:3", "data:12"])).toEqual([{ id: 3, category: "about" }, { id: 12, category: "data" }]);
  });

  test.each([[[]], [["nope:3"]], [["about:x"]], [["about:0"]], [["about:3", "data:3"]], [[null]]])("%j isn't one", (values) => {
    expect(readFaqOrder(values)).toBeNull();
  });
});
