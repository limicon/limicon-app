/**
 * The site's theme: its colors, fonts and how round its buttons are, picked by admins on the
 * Website pages and used across the public site, the Members area and the console.
 *
 * Every teal and cream in the app is a CSS token kept at its own lightness (app/app.css). A theme
 * moves only the hue and strength of two color families, the main color (`brand`) and the warm
 * accent (`warm`), so text keeps the contrast it was designed with whatever the colors become.
 */

export const FONTS = [
  { key: "system", label: "Plain (your device's font)", stack: "ui-sans-serif, system-ui, sans-serif" },
  { key: "inter", label: "Inter", stack: '"Inter Variable", ui-sans-serif, sans-serif' },
  { key: "dm-sans", label: "DM Sans", stack: '"DM Sans Variable", ui-sans-serif, sans-serif' },
  { key: "nunito", label: "Nunito", stack: '"Nunito Variable", ui-sans-serif, sans-serif' },
  { key: "work-sans", label: "Work Sans", stack: '"Work Sans Variable", ui-sans-serif, sans-serif' },
  { key: "space-grotesk", label: "Space Grotesk", stack: '"Space Grotesk Variable", ui-sans-serif, sans-serif' },
  { key: "josefin-sans", label: "Josefin Sans", stack: '"Josefin Sans Variable", ui-sans-serif, sans-serif' },
  { key: "serif", label: "Plain serif", stack: "ui-serif, Georgia, serif" },
  { key: "fraunces", label: "Fraunces", stack: '"Fraunces Variable", ui-serif, Georgia, serif' },
  { key: "playfair", label: "Playfair Display", stack: '"Playfair Display Variable", ui-serif, Georgia, serif' },
  { key: "lora", label: "Lora", stack: '"Lora Variable", ui-serif, Georgia, serif' },
  { key: "source-serif", label: "Source Serif", stack: '"Source Serif 4 Variable", ui-serif, Georgia, serif' },
  { key: "cormorant", label: "Cormorant Garamond", stack: '"Cormorant Garamond Variable", ui-serif, Georgia, serif' },
  { key: "caveat", label: "Caveat (handwriting)", stack: '"Caveat Variable", cursive' },
] as const;
export type FontKey = (typeof FONTS)[number]["key"];
const FONT_KEYS = FONTS.map((f) => f.key) as readonly FontKey[];

export const RADII = [
  { value: "square", label: "Square", css: "0px" },
  { value: "rounded", label: "Rounded", css: "0.5rem" },
  { value: "pill", label: "Pill", css: "999px" },
] as const;
export type Radius = (typeof RADII)[number]["value"];

export type SiteTheme = {
  /** The preset it started from, or "custom" once its colors were changed by hand. */
  preset: string;
  brandHue: number;
  brandChroma: number;
  warmHue: number;
  warmChroma: number;
  headingFont: FontKey;
  bodyFont: FontKey;
  radius: Radius;
};

export const DEFAULT_THEME: SiteTheme = {
  preset: "limicon",
  brandHue: 213.8,
  brandChroma: 0.0656,
  warmHue: 71.46,
  warmChroma: 0.0245,
  headingFont: "system",
  bodyFont: "system",
  radius: "square",
};

/** Ready-made themes. Their colors keep away from pink and lilac (the team's call). */
export const PRESETS: { key: string; label: string; description: string; theme: SiteTheme }[] = [
  { key: "limicon", label: "Limicon", description: "Deep teal and cream, as the site started.", theme: DEFAULT_THEME },
  {
    key: "dusk",
    label: "Dusk",
    description: "Evening indigo with an orange glow.",
    theme: { preset: "dusk", brandHue: 278, brandChroma: 0.085, warmHue: 55, warmChroma: 0.06, headingFont: "fraunces", bodyFont: "inter", radius: "rounded" },
  },
  {
    key: "dawn",
    label: "Dawn",
    description: "Sunrise amber and soft gold.",
    theme: { preset: "dawn", brandHue: 64, brandChroma: 0.085, warmHue: 85, warmChroma: 0.05, headingFont: "cormorant", bodyFont: "source-serif", radius: "rounded" },
  },
  {
    key: "forest",
    label: "Forest",
    description: "Moss green and parchment.",
    theme: { preset: "forest", brandHue: 150, brandChroma: 0.07, warmHue: 85, warmChroma: 0.035, headingFont: "lora", bodyFont: "work-sans", radius: "rounded" },
  },
  {
    key: "ocean",
    label: "Ocean",
    description: "Clear blue and sand.",
    theme: { preset: "ocean", brandHue: 245, brandChroma: 0.1, warmHue: 80, warmChroma: 0.03, headingFont: "dm-sans", bodyFont: "dm-sans", radius: "pill" },
  },
  {
    key: "ember",
    label: "Ember",
    description: "Rust red and warm ash.",
    theme: { preset: "ember", brandHue: 32, brandChroma: 0.1, warmHue: 70, warmChroma: 0.04, headingFont: "playfair", bodyFont: "nunito", radius: "square" },
  },
  {
    key: "stone",
    label: "Stone",
    description: "Quiet greys, nearly no color.",
    theme: { preset: "stone", brandHue: 230, brandChroma: 0.01, warmHue: 70, warmChroma: 0.01, headingFont: "space-grotesk", bodyFont: "inter", radius: "square" },
  },
];

const num = (value: unknown, min: number, max: number, fallback: number) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;

/** The most saturated a theme's colors may be; beyond it, screens can't show the color. */
export const CHROMA_MAX = 0.2;

/** A theme read back from the database or a form, with anything out of range set right. */
export function cleanTheme(value: unknown): SiteTheme {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const d = DEFAULT_THEME;
  return {
    preset: typeof v.preset === "string" && /^[a-z-]{1,20}$/.test(v.preset) ? v.preset : "custom",
    brandHue: num(v.brandHue, 0, 360, d.brandHue),
    brandChroma: num(v.brandChroma, 0, CHROMA_MAX, d.brandChroma),
    warmHue: num(v.warmHue, 0, 360, d.warmHue),
    warmChroma: num(v.warmChroma, 0, CHROMA_MAX, d.warmChroma),
    headingFont: pick(v.headingFont, FONT_KEYS, d.headingFont),
    bodyFont: pick(v.bodyFont, FONT_KEYS, d.bodyFont),
    radius: pick(v.radius, RADII.map((r) => r.value), d.radius),
  };
}

export function fontStack(key: FontKey) {
  return FONTS.find((f) => f.key === key)!.stack;
}

/** The CSS custom properties that apply a theme, for a style attribute or a :root rule. */
export function themeVars(theme: SiteTheme): Record<string, string> {
  return {
    "--brand-hue": theme.brandHue.toFixed(2),
    "--brand-chroma": theme.brandChroma.toFixed(4),
    "--warm-hue": theme.warmHue.toFixed(2),
    "--warm-chroma": theme.warmChroma.toFixed(4),
    "--font-body": fontStack(theme.bodyFont),
    "--font-heading": fontStack(theme.headingFont),
    "--site-radius": RADII.find((r) => r.value === theme.radius)!.css,
  };
}

/**
 * A stylesheet rule applying the theme to the whole page. Every value comes from `cleanTheme`.
 * `html:root` outranks app.css's own `:root` defaults wherever the stylesheets load.
 */
export function themeCss(theme: SiteTheme): string {
  return `html:root{${Object.entries(themeVars(theme)).map(([k, v]) => `${k}:${v}`).join(";")}}`;
}

/**
 * The theme's named colors, offered for text, buttons, shapes and backgrounds in the page editor.
 * Each follows the theme; their values match the tokens of the same hex in app/app.css.
 */
export const THEME_COLORS = [
  { key: "night", label: "Night", family: "brand", l: 0.1838, k: 0.2245, dh: 6.79 },
  { key: "deep", label: "Deep", family: "brand", l: 0.3183, k: 0.6379, dh: -1.11 },
  { key: "main", label: "Main", family: "brand", l: 0.4933, k: 1, dh: 0 },
  { key: "light", label: "Light", family: "brand", l: 0.7934, k: 0.9577, dh: -2.14 },
  { key: "line", label: "Mist", family: "brand", l: 0.8762, k: 0.282, dh: -8.49 },
  { key: "soft", label: "Soft", family: "brand", l: 0.9593, k: 0.2424, dh: -12.1 },
  { key: "bark", label: "Bark", family: "warm", l: 0.2466, k: 1.0553, dh: -10.47 },
  { key: "cream", label: "Cream", family: "warm", l: 0.9312, k: 1, dh: 0 },
  { key: "white", label: "White", family: null, l: 1, k: 0, dh: 0 },
] as const;
export type ThemeColorKey = (typeof THEME_COLORS)[number]["key"];
const THEME_COLOR_KEYS = THEME_COLORS.map((c) => c.key) as readonly ThemeColorKey[];

/** A color in the page editor: one of the theme's, which follows the theme, or a fixed one. */
export type ColorRef = `theme:${ThemeColorKey}` | `#${string}`;

const HEX = /^#[0-9a-f]{6}$/;

export function cleanColor(value: unknown, fallback: ColorRef | null): ColorRef | null {
  if (typeof value !== "string") return fallback;
  const v = value.trim().toLowerCase();
  if (HEX.test(v)) return v as ColorRef;
  if (v.startsWith("theme:") && THEME_COLOR_KEYS.includes(v.slice(6) as ThemeColorKey)) return v as ColorRef;
  return fallback;
}

/** A color as CSS. Theme colors are written as formulas so they follow a theme being tried out. */
export function colorCss(ref: ColorRef | null | undefined): string | undefined {
  if (!ref) return undefined;
  if (ref.startsWith("#")) return ref;
  const c = THEME_COLORS.find((t) => `theme:${t.key}` === ref);
  if (!c) return undefined;
  if (!c.family) return "#ffffff";
  return `oklch(${c.l} calc(var(--${c.family}-chroma) * ${c.k}) calc(var(--${c.family}-hue) + ${c.dh}))`;
}

/** A theme color's value as hex for the theme given, to show it in a color picker. */
export function themeColorHex(key: ThemeColorKey, theme: SiteTheme): string {
  const c = THEME_COLORS.find((t) => t.key === key)!;
  if (!c.family) return "#ffffff";
  const chroma = (c.family === "brand" ? theme.brandChroma : theme.warmChroma) * c.k;
  const hue = (c.family === "brand" ? theme.brandHue : theme.warmHue) + c.dh;
  return oklchToHex(c.l, chroma, hue);
}

/** A picked color's hue and chroma, which become a theme's main or accent color. */
export function hueAndChroma(hex: string): { hue: number; chroma: number } {
  const { c, h } = hexToOklch(hex);
  return { hue: Math.round(h * 10) / 10, chroma: Math.min(CHROMA_MAX, Math.round(c * 10000) / 10000) };
}

export function hexToOklch(hex: string): { l: number; c: number; h: number } {
  const n = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = n.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c: Math.hypot(A, B), h };
}

export function oklchToHex(L: number, C: number, H: number): string {
  const a = C * Math.cos((H * Math.PI) / 180);
  const b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return `#${rgb
    .map((v) => {
      const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, srgb)) * 255).toString(16).padStart(2, "0");
    })
    .join("")}`;
}
