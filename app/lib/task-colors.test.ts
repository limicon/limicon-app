import { expect, test } from "vitest";

import { composeTopics } from "./inbox";
import { SUBJECT_COLORS, subjectColor } from "./task-colors";

test("every inbox subject has its own row color, and a task without one is plain", () => {
  const topics = composeTopics(true).map((t) => t.value);
  expect(Object.keys(SUBJECT_COLORS).sort()).toEqual([...topics].sort());
  const colors = [null, ...topics].map(subjectColor);
  expect(new Set(colors).size).toBe(colors.length);
  expect(subjectColor("retired")).toBe(subjectColor("other"));
});
