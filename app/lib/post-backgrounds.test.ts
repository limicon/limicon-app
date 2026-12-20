import { describe, expect, test } from "vitest";

import { checkBackground, POST_BACKGROUNDS } from "./post-backgrounds";

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, two: string) {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe("post backgrounds", () => {
  test.each(POST_BACKGROUNDS)("text is readable on every color of $label", ({ text, colors, style }) => {
    for (const color of colors) expect(contrast(text, color), color).toBeGreaterThanOrEqual(4.5);
    const drawn = `${style.backgroundColor ?? ""} ${style.backgroundImage ?? ""}`.match(/#[0-9A-F]{6}/gi) ?? [];
    expect([...new Set(drawn)].sort()).toEqual([...colors].sort());
  });

  test("only short posts without a photo get one, and only one on the list", () => {
    expect(checkBackground("ocean", { body: "Hello", hasPhoto: false })).toBe("ocean");
    expect(checkBackground("ocean", { body: "Hello", hasPhoto: true })).toBeNull();
    expect(checkBackground("ocean", { body: "x".repeat(251), hasPhoto: false })).toBeNull();
    expect(checkBackground("ocean", { body: "a\n".repeat(9), hasPhoto: false })).toBeNull();
    expect(checkBackground("nope", { body: "Hello", hasPhoto: false })).toBeNull();
  });
});
