import { expect, test } from "vitest";

import { AI_FEATURES, AI_LEVELS, DEFAULT_AI_LEVEL, includes, isAiLevel, readsProfile, searchesWithAi } from "./ai-integration";

const kept = (level: (typeof AI_LEVELS)[number]) => AI_FEATURES.filter((f) => includes(level, f)).map((f) => f.key);

test("each step left on the slider crosses off more features, and full integration is the default", () => {
  expect(DEFAULT_AI_LEVEL).toBe("full");
  expect(kept("full")).toEqual(["search", "found", "matches", "why"]);
  expect(kept("private")).toEqual(["search"]);
  expect(kept("none")).toEqual([]);
});

test("only full integration lets AI read a profile, and only no integration searches without AI", () => {
  expect(AI_LEVELS.map(readsProfile)).toEqual([false, false, true]);
  expect(AI_LEVELS.map(searchesWithAi)).toEqual([false, true, true]);
});

test("isAiLevel accepts only the three levels", () => {
  expect(AI_LEVELS.every(isAiLevel)).toBe(true);
  expect(isAiLevel("some")).toBe(false);
  expect(isAiLevel(null)).toBe(false);
});
