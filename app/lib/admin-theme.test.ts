import { describe, expect, it } from "vitest";

import { ADMIN_COLORS, adminColorVars } from "./admin-theme";
import { CHROMA_MAX, DEFAULT_THEME, hexToOklch, themeColorHex } from "./site-theme";

const adminTheme = { ...DEFAULT_THEME, ...ADMIN_COLORS };

describe("the admin console's colors", () => {
  it("make the main color the knot's amber gold and the accent its teal blue", () => {
    const main = hexToOklch(themeColorHex("main", adminTheme));
    expect(main.h).toBeGreaterThan(55);
    expect(main.h).toBeLessThan(80);
    expect(main.c).toBeGreaterThan(0.1);
    const accent = hexToOklch(themeColorHex("cream", adminTheme));
    expect(accent.h).toBeGreaterThan(200);
    expect(accent.h).toBeLessThan(240);
  });

  it("stay strong enough to show yet within what screens can show", () => {
    expect(ADMIN_COLORS.brandChroma).toBeLessThanOrEqual(CHROMA_MAX);
    expect(ADMIN_COLORS.warmChroma).toBeLessThanOrEqual(CHROMA_MAX);
  });

  it("set both color families and nothing else, so the site's fonts still apply", () => {
    expect(Object.keys(adminColorVars()).sort()).toEqual(["--brand-chroma", "--brand-hue", "--warm-chroma", "--warm-hue"]);
  });
});
