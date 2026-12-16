import { describe, expect, test } from "vitest";

import { cleanColor, cleanTheme, colorCss, DEFAULT_THEME, hexToOklch, hueAndChroma, oklchToHex, PRESETS, themeColorHex, themeCss } from "./site-theme";

describe("cleanTheme", () => {
  test("keeps a good theme and fills in what's missing or wrong", () => {
    expect(cleanTheme(PRESETS[1]!.theme)).toEqual(PRESETS[1]!.theme);
    expect(cleanTheme(null)).toEqual({ ...DEFAULT_THEME, preset: "custom" });
    expect(cleanTheme({ preset: "members-dreamy", brandHue: 999, brandChroma: 5, headingFont: "wingdings", radius: "blob" })).toEqual({
      ...DEFAULT_THEME,
      preset: "members-dreamy",
      brandHue: 360,
      brandChroma: 0.2,
    });
  });

  test("its CSS can't carry anything but numbers and the listed fonts", () => {
    const css = themeCss(cleanTheme({ brandHue: "1;}body{display:none", headingFont: "x}</style><script>" }));
    expect(css).not.toContain("</style>");
    expect(css).not.toContain("display:none");
    expect(css.startsWith("html:root{--brand-hue:213.80;")).toBe(true);
  });
});

test("text and button styles keep what's sensible, start as the site always looked, and stay CSS-safe", () => {
  const theme = cleanTheme({
    text: { heading: { size: 9999, weight: 650, font: "serif", color: "red", uppercase: true }, body: "nope" },
    buttons: { primary: { fill: null, radius: 12, padX: -5, shadow: true } },
  });
  expect(theme.text.heading).toEqual({ ...DEFAULT_THEME.text.heading, size: 160, weight: 600, font: "serif", uppercase: true });
  expect(theme.text.body).toEqual(DEFAULT_THEME.text.body);
  expect(theme.buttons.primary).toEqual({ ...DEFAULT_THEME.buttons.primary, fill: null, radius: 12, padX: 0, shadow: true });
  const css = themeCss(theme);
  expect(css).toContain("--tx-heading-size:160px");
  expect(css).toContain("--btn-primary-fill:transparent");
  expect(css).toContain("--btn-secondary-radius:var(--site-radius)");
});

test("cleanColor allows only theme colors and plain hex", () => {
  expect(cleanColor("theme:main", null)).toBe("theme:main");
  expect(cleanColor("#AABBCC", null)).toBe("#aabbcc");
  expect(cleanColor("theme:nope", null)).toBeNull();
  expect(cleanColor("red", "theme:deep")).toBe("theme:deep");
  expect(cleanColor("#fff; background:url(x)", null)).toBeNull();
});

test("colorCss writes theme colors as formulas that follow the theme", () => {
  expect(colorCss("#123456")).toBe("#123456");
  expect(colorCss("theme:main")).toBe("oklch(0.4933 calc(var(--brand-chroma) * 1) calc(var(--brand-hue) + 0))");
  expect(colorCss(null)).toBeUndefined();
});

test("the Limicon theme's colors are the ones the site started with", () => {
  expect(themeColorHex("deep", DEFAULT_THEME)).toBe("#15383f");
  expect(themeColorHex("main", DEFAULT_THEME)).toBe("#2e6b78");
  expect(themeColorHex("cream", DEFAULT_THEME)).toBe("#f3e6d7");
});

test("a picked color becomes a hue and strength, and converts back", () => {
  const { l, c, h } = hexToOklch("#d2742c");
  expect(oklchToHex(l, c, h)).toBe("#d2742c");
  expect(hueAndChroma("#2e6b78")).toEqual({ hue: 213.8, chroma: 0.0656 });
});
