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
  { key: "sora", label: "Sora", stack: '"Sora Variable", ui-sans-serif, sans-serif' },
  { key: "figtree", label: "Figtree", stack: '"Figtree Variable", ui-sans-serif, sans-serif' },
  { key: "dm-sans", label: "DM Sans", stack: '"DM Sans Variable", ui-sans-serif, sans-serif' },
  { key: "nunito", label: "Nunito", stack: '"Nunito Variable", ui-sans-serif, sans-serif' },
  { key: "work-sans", label: "Work Sans", stack: '"Work Sans Variable", ui-sans-serif, sans-serif' },
  { key: "space-grotesk", label: "Space Grotesk", stack: '"Space Grotesk Variable", ui-sans-serif, sans-serif' },
  { key: "josefin-sans", label: "Josefin Sans", stack: '"Josefin Sans Variable", ui-sans-serif, sans-serif' },
  { key: "serif", label: "Plain serif", stack: "ui-serif, Georgia, serif" },
  { key: "marcellus", label: "Marcellus", stack: '"Marcellus", ui-serif, Georgia, serif' },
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

/**
 * How one kind of words looks on the public site's pages: the page title (and the event's name),
 * headings, subheadings and paragraphs. A font is the theme's headings or text font, or one of its
 * own; a color of null keeps the section's own ink, so words stay readable on dark sections.
 */
export type TextStyle = {
  font: "heading" | "body" | FontKey;
  /** Pixels. */
  size: number;
  weight: number;
  lineHeight: number;
  /** Hundredths of the font size. */
  letterSpacing: number;
  color: ColorRef | null;
  uppercase: boolean;
  italic: boolean;
};
export const TEXT_STYLES = [
  { key: "title", label: "Page title", sample: "Welcome to Limicon" },
  { key: "heading", label: "Heading", sample: "What happens at Limicon" },
  { key: "subheading", label: "Subheading", sample: "Open space sessions" },
  { key: "body", label: "Paragraph", sample: "Sessions, gatherings and conversations, all month long." },
] as const;
export type TextStyleKey = (typeof TEXT_STYLES)[number]["key"];

/**
 * How the buttons sections' buttons look: Main (filled) and Second (outlined) styles. A fill or
 * border of null has none; text and border colors of null follow the section's own ink. Corners of
 * null follow the theme's button corners.
 */
export type ButtonStyle = {
  fill: ColorRef | null;
  hoverFill: ColorRef | null;
  text: ColorRef | null;
  border: ColorRef | null;
  borderWidth: number;
  radius: number | null;
  padX: number;
  padY: number;
  size: number;
  weight: number;
  letterSpacing: number;
  uppercase: boolean;
  shadow: boolean;
};
export const BUTTON_STYLES = [
  { key: "primary", label: "Main button" },
  { key: "secondary", label: "Second button" },
] as const;
export type ButtonStyleKey = (typeof BUTTON_STYLES)[number]["key"];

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
  text: Record<TextStyleKey, TextStyle>;
  buttons: Record<ButtonStyleKey, ButtonStyle>;
};

/** The text styles as the site has always drawn them. */
export const DEFAULT_TEXT: Record<TextStyleKey, TextStyle> = {
  title: { font: "heading", size: 36, weight: 600, lineHeight: 1.11, letterSpacing: 0, color: null, uppercase: false, italic: false },
  heading: { font: "heading", size: 24, weight: 600, lineHeight: 1.33, letterSpacing: 0, color: null, uppercase: false, italic: false },
  subheading: { font: "heading", size: 20, weight: 600, lineHeight: 1.4, letterSpacing: 0, color: null, uppercase: false, italic: false },
  body: { font: "body", size: 16, weight: 400, lineHeight: 1.625, letterSpacing: 0, color: null, uppercase: false, italic: false },
};

/** The buttons as the site has always drawn them. */
export const DEFAULT_BUTTONS: Record<ButtonStyleKey, ButtonStyle> = {
  primary: { fill: "theme:main", hoverFill: "theme:deep", text: "theme:white", border: null, borderWidth: 0, radius: null, padX: 20, padY: 10, size: 16, weight: 600, letterSpacing: 0, uppercase: false, shadow: false },
  secondary: { fill: null, hoverFill: null, text: null, border: null, borderWidth: 2, radius: null, padX: 20, padY: 8, size: 16, weight: 600, letterSpacing: 0, uppercase: false, shadow: false },
};

export const DEFAULT_THEME: SiteTheme = {
  preset: "public",
  brandHue: 213.8,
  brandChroma: 0.0656,
  warmHue: 71.46,
  warmChroma: 0.0245,
  headingFont: "system",
  bodyFont: "system",
  radius: "square",
  text: DEFAULT_TEXT,
  buttons: DEFAULT_BUTTONS,
};

/**
 * Ready-made themes: the site as it is, and the three members-area looks from the Customization
 * Mockup, matched to its colors and fonts (Basic is the mockup's Simple). A theme sets colors,
 * fonts and corners only, so the mockup's backgrounds, photos and doorways aren't part of them.
 */
export const PRESETS: { key: string; label: string; description: string; theme: SiteTheme }[] = [
  { key: "public", label: "Public Site", description: "Deep teal and cream, as the site is now.", theme: DEFAULT_THEME },
  {
    key: "members-basic",
    label: "Members Basic",
    description: "The mockup's clear teal, with amber and Sora.",
    theme: { ...DEFAULT_THEME, preset: "members-basic", brandHue: 207, brandChroma: 0.1, warmHue: 70, warmChroma: 0.06, headingFont: "sora", bodyFont: "sora", radius: "rounded" },
  },
  {
    key: "members-dreamy",
    label: "Members Dreamy",
    description: "Glowing aqua and gold, softly rounded.",
    theme: { ...DEFAULT_THEME, preset: "members-dreamy", brandHue: 190, brandChroma: 0.11, warmHue: 83, warmChroma: 0.07, headingFont: "sora", bodyFont: "sora", radius: "pill" },
  },
  {
    key: "members-immersive",
    label: "Members Immersive",
    description: "Deep night ink and gold, in Marcellus and Figtree.",
    theme: { ...DEFAULT_THEME, preset: "members-immersive", brandHue: 294, brandChroma: 0.075, warmHue: 83, warmChroma: 0.07, headingFont: "marcellus", bodyFont: "figtree", radius: "rounded" },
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
    text: Object.fromEntries(TEXT_STYLES.map(({ key }) => [key, cleanTextStyle(obj(obj(v.text)[key]), d.text[key])])) as SiteTheme["text"],
    buttons: Object.fromEntries(BUTTON_STYLES.map(({ key }) => [key, cleanButtonStyle(obj(obj(v.buttons)[key]), d.buttons[key])])) as SiteTheme["buttons"],
  };
}

const obj = (value: unknown) => (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
const WEIGHT_STEPS = [300, 400, 500, 600, 700, 800];
const weight = (value: unknown, fallback: number) => {
  const n = num(value, 100, 900, fallback);
  return WEIGHT_STEPS.reduce((best, w) => (Math.abs(w - n) < Math.abs(best - n) ? w : best), WEIGHT_STEPS[0]!);
};
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
/** A color that may be "none": null stays null, anything unreadable takes the fallback. */
const color = (value: unknown, fallback: ColorRef | null) => (value === null ? null : cleanColor(value, fallback));

function cleanTextStyle(v: Record<string, unknown>, d: TextStyle): TextStyle {
  return {
    font: v.font === "heading" || v.font === "body" ? v.font : pick(v.font, FONT_KEYS, d.font as FontKey),
    size: Math.round(num(v.size, 8, 160, d.size)),
    weight: weight(v.weight, d.weight),
    lineHeight: Math.round(num(v.lineHeight, 0.8, 3, d.lineHeight) * 1000) / 1000,
    letterSpacing: Math.round(num(v.letterSpacing, -10, 50, d.letterSpacing)),
    color: color(v.color, d.color),
    uppercase: bool(v.uppercase, d.uppercase),
    italic: bool(v.italic, d.italic),
  };
}

function cleanButtonStyle(v: Record<string, unknown>, d: ButtonStyle): ButtonStyle {
  return {
    fill: color(v.fill, d.fill),
    hoverFill: color(v.hoverFill, d.hoverFill),
    text: color(v.text, d.text),
    border: color(v.border, d.border),
    borderWidth: Math.round(num(v.borderWidth, 0, 12, d.borderWidth)),
    radius: v.radius === null ? null : v.radius === undefined ? d.radius : Math.round(num(v.radius, 0, 999, d.radius ?? 0)),
    padX: Math.round(num(v.padX, 0, 80, d.padX)),
    padY: Math.round(num(v.padY, 0, 40, d.padY)),
    size: Math.round(num(v.size, 10, 40, d.size)),
    weight: weight(v.weight, d.weight),
    letterSpacing: Math.round(num(v.letterSpacing, -10, 50, d.letterSpacing)),
    uppercase: bool(v.uppercase, d.uppercase),
    shadow: bool(v.shadow, d.shadow),
  };
}

/** A text style's font as CSS. */
export function textStyleFont(font: TextStyle["font"]) {
  return font === "heading" ? "var(--font-heading), var(--font-body)" : font === "body" ? "var(--font-body)" : fontStack(font);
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
    ...textVars(theme),
    ...buttonVars(theme),
  };
}

/** Each text style as --tx-<style>-<property>, which app.css's `.site-sec` rules read. */
function textVars(theme: SiteTheme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const { key } of TEXT_STYLES) {
    const t = theme.text[key];
    const p = `--tx-${key}`;
    vars[`${p}-font`] = textStyleFont(t.font);
    vars[`${p}-size`] = `${t.size}px`;
    vars[`${p}-weight`] = String(t.weight);
    vars[`${p}-lh`] = String(t.lineHeight);
    vars[`${p}-ls`] = `${t.letterSpacing / 100}em`;
    vars[`${p}-case`] = t.uppercase ? "uppercase" : "none";
    vars[`${p}-style`] = t.italic ? "italic" : "normal";
    // No color keeps the section's own ink.
    vars[`${p}-color`] = colorCss(t.color) ?? "currentColor";
  }
  return vars;
}

/** Each button style as --btn-<style>-<property>, which app.css's `.site-btn` rules read. */
function buttonVars(theme: SiteTheme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const { key } of BUTTON_STYLES) {
    const b = theme.buttons[key];
    const p = `--btn-${key}`;
    vars[`${p}-fill`] = colorCss(b.fill) ?? "transparent";
    vars[`${p}-hover`] = colorCss(b.hoverFill ?? b.fill) ?? "transparent";
    vars[`${p}-text`] = colorCss(b.text) ?? "currentColor";
    vars[`${p}-border`] = `${b.borderWidth}px solid ${colorCss(b.border) ?? "currentColor"}`;
    vars[`${p}-radius`] = b.radius === null ? "var(--site-radius)" : `${b.radius}px`;
    vars[`${p}-pad`] = `${b.padY}px ${b.padX}px`;
    vars[`${p}-size`] = `${b.size}px`;
    vars[`${p}-weight`] = String(b.weight);
    vars[`${p}-ls`] = `${b.letterSpacing / 100}em`;
    vars[`${p}-case`] = b.uppercase ? "uppercase" : "none";
    vars[`${p}-shadow`] = b.shadow ? "0 6px 18px rgb(0 0 0 / 0.2)" : "none";
  }
  return vars;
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
