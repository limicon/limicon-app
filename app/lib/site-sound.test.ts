import { expect, test } from "vitest";

import { nextSoundChoice, readSoundChoice } from "./site-sound";

test("a visitor who never chose, or whose browser kept something else, hears clicks only", () => {
  expect([null, "", "loud"].map(readSoundChoice)).toEqual(["clicks", "clicks", "clicks"]);
  expect(["clicks", "lake", "off"].map(readSoundChoice)).toEqual(["clicks", "lake", "off"]);
});

test("the button adds the lake, then silences everything, then brings it back", () => {
  expect(nextSoundChoice("clicks")).toBe("lake");
  expect(nextSoundChoice("lake")).toBe("off");
  expect(nextSoundChoice("off")).toBe("lake");
});
