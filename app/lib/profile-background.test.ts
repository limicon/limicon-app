import { describe, expect, test } from "vitest";

import { backgroundColumns, backgroundFromColumns, backgroundKind, backgroundStyle, parseBackground } from "./profile-background";

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
};
const photoKey = "3f2a1b4c-0000-4000-8000-000000000001.jpg";

describe("parseBackground", () => {
  test("reads each kind, keeping only the fields that kind uses", () => {
    const colors = { backgroundPhotoKey: photoKey, backgroundColor1: "#15383F", backgroundColor2: "#b3361e" };
    expect(parseBackground(form({ ...colors, backgroundKind: "none" }))).toEqual({ background: null });
    expect(parseBackground(form({ ...colors, backgroundKind: "photo" }))).toEqual({ background: { photoKey } });
    expect(parseBackground(form({ ...colors, backgroundKind: "color" }))).toEqual({ background: { colors: ["#15383f"] } });
    expect(parseBackground(form({ ...colors, backgroundKind: "gradient" }))).toEqual({ background: { colors: ["#15383f", "#b3361e"] } });
    expect(parseBackground(form({}))).toEqual({ background: null });
  });

  test("refuses a missing photo, another site's file or a color that isn't hex", () => {
    expect(parseBackground(form({ backgroundKind: "photo" })).error).toBeTruthy();
    expect(parseBackground(form({ backgroundKind: "photo", backgroundPhotoKey: "../secret.png" })).error).toBeTruthy();
    expect(parseBackground(form({ backgroundKind: "color", backgroundColor1: "red" })).error).toBeTruthy();
    expect(parseBackground(form({ backgroundKind: "gradient", backgroundColor1: "#ffffff", backgroundColor2: "url(x)" })).error).toBeTruthy();
  });
});

describe("columns", () => {
  test("round-trip, with at most one column set", () => {
    for (const background of [null, { photoKey }, { colors: ["#15383f"] as [string] }, { colors: ["#15383f", "#ffffff"] as [string, string] }]) {
      const { photoKey: key, colors } = backgroundColumns(background);
      expect(key === null || colors === null).toBe(true);
      expect(backgroundFromColumns(key, colors)).toEqual(background);
    }
  });

  test("ignore malformed values", () => {
    expect(backgroundFromColumns("nope", ["red"])).toBeNull();
  });
});

test("backgroundKind and backgroundStyle", () => {
  expect(backgroundKind({ colors: ["#000000", "#ffffff"] })).toBe("gradient");
  expect(backgroundStyle({ colors: ["#000000"] })).toEqual({ backgroundColor: "#000000" });
  expect(backgroundStyle({ colors: ["#000000", "#ffffff"] })).toEqual({ backgroundImage: "linear-gradient(135deg, #000000, #ffffff)" });
  expect(backgroundStyle({ photoKey })?.backgroundImage).toBe(`url("/media/${photoKey}")`);
});
