import { describe, expect, test } from "vitest";

import { backgroundColumns, backgroundFromColumns, backgroundKind, backgroundStyle, coverOverflow, dragPosition, parseBackground, type ProfileBackground } from "./profile-background";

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
    expect(parseBackground(form({ ...colors, backgroundKind: "photo" }))).toEqual({ background: { photoKey, position: { x: 50, y: 50 } } });
    expect(parseBackground(form({ ...colors, backgroundKind: "photo", backgroundPhotoX: "12.4", backgroundPhotoY: "140" })).background)
      .toEqual({ photoKey, position: { x: 12, y: 100 } });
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
    const backgrounds: ProfileBackground[] = [null, { photoKey, position: { x: 20, y: 80 } }, { colors: ["#15383f"] }, { colors: ["#15383f", "#ffffff"] }];
    for (const background of backgrounds) {
      const { photoKey: key, colors, photoX, photoY } = backgroundColumns(background);
      expect(key === null || colors === null).toBe(true);
      expect(backgroundFromColumns(key, colors, photoX, photoY)).toEqual(background);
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
  expect(backgroundStyle({ photoKey, position: { x: 30, y: 0 } })).toMatchObject({ backgroundImage: `url("/media/${photoKey}")`, backgroundPosition: "30% 0%" });
});

describe("dragging a photo", () => {
  test("a tall photo in a 3:1 frame overflows only up and down", () => {
    expect(coverOverflow({ width: 1000, height: 1000 }, { width: 600, height: 200 })).toEqual({ x: 0, y: 400 });
  });

  test("dragging down shows more of the top, and stops at the edges", () => {
    const overflow = { x: 0, y: 400 };
    expect(dragPosition({ x: 50, y: 50 }, 30, 100, overflow)).toEqual({ x: 50, y: 25 });
    expect(dragPosition({ x: 50, y: 50 }, 0, -1000, overflow)).toEqual({ x: 50, y: 100 });
  });
});
