/**
 * The public website's pages: their sections, and reading a page posted from the page editor.
 * Shared by the editor, the pages and the server, so all three agree on what a section holds.
 *
 * A page is a list of sections. The editor keeps the whole page as one value, so it can undo,
 * redo and autosave it, and posts it as JSON in a field called `page`: `{ meta, sections }`. The
 * server rebuilds the sections from it, keeping only what each kind uses.
 */
import { MEDIA_KEY } from "~/lib/media";
import { cleanRichText, safeHref, type RichDoc } from "~/lib/rich-text";
import { cleanColor, FONTS, type ColorRef, type FontKey } from "~/lib/site-theme";

export const SECTION_KINDS = [
  { type: "canvas", label: "Free layout", help: "Text boxes, images, buttons and shapes you place anywhere, like a poster." },
  { type: "text", label: "Text", help: "Headings, paragraphs, lists, links and images, like a document." },
  { type: "image", label: "Image", help: "One picture, with an optional caption." },
  { type: "imageText", label: "Image and text", help: "A picture beside text." },
  { type: "columns", label: "Columns", help: "Two or three blocks of text side by side." },
  { type: "buttons", label: "Buttons", help: "One or more buttons linking to pages, such as Register." },
  { type: "event", label: "Event", help: "The event's image, name, teaser, dates and About, from the Settings page." },
  { type: "dock", label: "Dock at night", help: "The full-screen welcome: the dock at night, words on its sign and three messages in bottles." },
  { type: "steps", label: "Steps", help: "A heading over numbered steps, each with a title and words, side by side or one under another." },
] as const;
export type SectionType = (typeof SECTION_KINDS)[number]["type"];

/** Whether text on a background is dark or light. */
export type Ink = "dark" | "light";

/** A section's background. The first three are the starting styles; the rest admins design. */
export type Background =
  | { kind: "plain" | "tint" | "dark" }
  /** The dock at night behind the section, lit by the visitor's light; its words sit on a paper scroll. */
  | { kind: "night" }
  | { kind: "color"; color: ColorRef; ink: Ink }
  | { kind: "gradient"; from: ColorRef; to: ColorRef; angle: number; ink: Ink }
  | { kind: "image"; imageKey: string | null; overlay: ColorRef; overlayOpacity: number; fixed: boolean; ink: Ink };
export type BackgroundKind = Background["kind"];

export const BACKGROUND_KINDS: { value: BackgroundKind; label: string }[] = [
  { value: "plain", label: "Plain" },
  { value: "tint", label: "Tinted" },
  { value: "dark", label: "Dark" },
  { value: "color", label: "Color" },
  { value: "gradient", label: "Gradient" },
  { value: "image", label: "Photo" },
  { value: "night", label: "Dock at night" },
];

/** How a section or element comes into view as visitors scroll to it. */
export const EFFECTS = [
  { value: "none", label: "None" },
  { value: "fade", label: "Fade in" },
  { value: "rise", label: "Rise up" },
  { value: "zoom", label: "Grow in" },
  { value: "slide-left", label: "Slide in from the left" },
  { value: "slide-right", label: "Slide in from the right" },
] as const;
export type Effect = (typeof EFFECTS)[number]["value"];

export type SiteButton = { label: string; href: string; style: "primary" | "secondary" };

/** A message in a bottle on the dock. Plain text: a blank line starts a paragraph, "- " a bullet. */
export type DockBottle = { title: string; message: string };
/** One of a steps section's steps. */
export type Step = { title: string; text: string };

/** The dock has three bottles, drawn in its photo. */
export const DOCK_BOTTLES = 3;
export const SIGN_MAX = 2000;
export const BOTTLE_TITLE_MAX = 80;
export const BOTTLE_MESSAGE_MAX = 2000;
export const STEPS_MAX = 8;
export const STEP_TITLE_MAX = 120;
export const STEP_TEXT_MAX = 1500;

/** The screens a free-layout section is laid out for, and the width each layout is drawn at. */
export const DEVICES = [
  { key: "desktop", label: "Desktop", width: 1000 },
  { key: "tablet", label: "Tablet", width: 768 },
  { key: "mobile", label: "Phone", width: 375 },
] as const;
export type Device = (typeof DEVICES)[number]["key"];
export const DESIGN_WIDTH: Record<Device, number> = { desktop: 1000, tablet: 768, mobile: 375 };

/** Where an element sits, in pixels of its layout's width (DESIGN_WIDTH). */
export type Box = { x: number; y: number; w: number; h: number };

type ElementBase = {
  id: string;
  /** The desktop layout, and the tablet and phone layouts once they're arranged by hand. */
  at: { desktop: Box; tablet: Box | null; mobile: Box | null };
  hide: Record<Device, boolean>;
  effect: Effect;
  /** 0 to 100. */
  opacity: number;
  /** Degrees, -180 to 180. */
  rotate: number;
  shadow: boolean;
  /** Where clicking it goes, or "" for nowhere. Buttons use their own `href`. */
  link: string;
};

/** A font for a text box or button: the theme's heading or body font, or one of its own. */
export type FontChoice = "heading" | "body" | FontKey;

export type TextElement = ElementBase & {
  kind: "text";
  doc: RichDoc | null;
  font: FontChoice;
  /** Font size in pixels on desktop; tablets scale it with the layout. */
  size: number;
  /** Font size on phones, or null to work it out from `size`. */
  sizeMobile: number | null;
  weight: number;
  lineHeight: number;
  /** Letter spacing in hundredths of the font size. */
  letterSpacing: number;
  color: ColorRef;
  fill: ColorRef | null;
  padding: number;
  radius: number;
};
export type ImageElement = ElementBase & {
  kind: "image";
  imageKey: string | null;
  alt: string;
  fit: "cover" | "contain";
  radius: number;
  border: ColorRef | null;
  borderWidth: number;
};
export type ButtonElement = ElementBase & {
  kind: "button";
  label: string;
  href: string;
  variant: "filled" | "outline" | "text";
  color: ColorRef;
  textColor: ColorRef;
  font: FontChoice;
  size: number;
};
export type ShapeElement = ElementBase & {
  kind: "shape";
  shape: "rect" | "ellipse" | "line";
  fill: ColorRef | null;
  /** A second color makes the fill a gradient. */
  fillTo: ColorRef | null;
  stroke: ColorRef | null;
  strokeWidth: number;
  radius: number;
};
export type CanvasElement = TextElement | ImageElement | ButtonElement | ShapeElement;
export type ElementKind = CanvasElement["kind"];

type CanvasFields = {
  type: "canvas";
  /** The section's height on each screen, in pixels of that layout's width. */
  height: { desktop: number; tablet: number | null; mobile: number | null };
  /**
   * Whether tablets and phones have layouts of their own. Without one, tablets show the desktop
   * layout scaled to fit, and phones show the elements one under another, top to bottom.
   */
  custom: { tablet: boolean; mobile: boolean };
  elements: CanvasElement[];
};

export type Section = {
  id: string;
  background: Background;
  effect: Effect;
  /** On the night background, the section's words continue on the paper of the section above (see paperRuns). */
  joinAbove?: boolean;
} & (
  | { type: "event" }
  | { type: "text"; doc: RichDoc | null }
  | { type: "image"; imageKey: string | null; alt: string; caption: string; size: "medium" | "full" }
  | { type: "imageText"; imageKey: string | null; alt: string; doc: RichDoc | null; imageSide: "left" | "right" }
  | { type: "columns"; columns: (RichDoc | null)[] }
  | { type: "buttons"; buttons: SiteButton[]; align: "left" | "center" }
  | { type: "dock"; sign: string; bottles: DockBottle[] }
  | { type: "steps"; heading: string; steps: Step[]; layout: "columns" | "list" }
  | CanvasFields
);
export type CanvasSection = Extract<Section, { type: "canvas" }>;

/** Kinds whose words go on a paper scroll when they're on the night background. */
export const ON_PAPER = new Set<Section["type"]>(["text", "image", "imageText", "columns", "steps"]);

/** Whether a section's words go on a paper scroll. */
export function onPaper(section: Section) {
  return section.background.kind === "night" && ON_PAPER.has(section.type);
}

/** Whether a section can continue the paper of the one before it. */
export function canJoinAbove(sections: Section[], index: number) {
  return index > 0 && onPaper(sections[index]) && onPaper(sections[index - 1]);
}

/**
 * The page's sections in runs that share one paper scroll: a section joins the run before it
 * when it asks to and both are on paper. Every other section is a run of its own.
 */
export function paperRuns(sections: Section[]): Section[][] {
  const runs: Section[][] = [];
  sections.forEach((section, i) => {
    if (section.joinAbove && canJoinAbove(sections, i)) runs[runs.length - 1].push(section);
    else runs.push([section]);
  });
  return runs;
}

export type PageMeta = { title: string; slug: string; menuLabel: string; inMenu: boolean; published: boolean };

export const SECTIONS_MAX = 60;
export const ELEMENTS_MAX = 80;
export const TITLE_MAX = 120;
export const MENU_LABEL_MAX = 40;
export const BUTTONS_MAX = 4;
export const CANVAS_HEIGHT_MAX = 4000;

/** Addresses the app already uses, which a page can't take. */
export const RESERVED_SLUGS = new Set([
  "home", "admin", "members", "members-only", "account", "sign-in", "sign-out", "tickets", "faq", "accessibility",
  "privacy", "conduct", "media", "auth", "api", "assets", "favicon.ico", "liminal", "policies", "upload", "version",
  // The console's address for a page not yet saved: /admin/website/new.
  "new",
]);

const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const ID = /^[a-z0-9-]{1,40}$/;

/** A page's address from its title, such as "Our history" → `our-history`. */
export function slugFromTitle(title: string) {
  return (
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "page"
  );
}

/** A short random id for a new section or element. */
export function newId() {
  return crypto.randomUUID().slice(0, 12);
}

const doc = (...paragraphs: { text: string; heading?: 2 | 3 }[]): RichDoc => ({
  type: "doc",
  content: paragraphs.map((p) =>
    p.heading
      ? { type: "heading", attrs: { level: p.heading, textAlign: "left" }, content: [{ type: "text", text: p.text }] }
      : { type: "paragraph", content: [{ type: "text", text: p.text }] },
  ),
} as RichDoc);

/** A new section, ready for the editor. A free layout starts with a heading and a line of text. */
export function newSection(type: SectionType, id: string): Section {
  const base = { id, background: { kind: "plain" } as Background, effect: "none" as Effect };
  switch (type) {
    case "event":
      return { ...base, type };
    case "text":
      return { ...base, type, doc: null };
    case "image":
      return { ...base, type, imageKey: null, alt: "", caption: "", size: "medium" };
    case "imageText":
      return { ...base, type, imageKey: null, alt: "", doc: null, imageSide: "left" };
    case "columns":
      return { ...base, type, columns: [null, null] };
    case "buttons":
      return { ...base, type, buttons: [{ label: "", href: "", style: "primary" }], align: "left" };
    case "dock":
      return {
        ...base,
        type,
        background: { kind: "night" },
        sign: "Welcome to Limicon.",
        bottles: Array.from({ length: DOCK_BOTTLES }, () => ({ title: "A message in a bottle", message: "" })),
      };
    case "steps":
      return {
        ...base,
        type,
        background: { kind: "night" },
        heading: "How it works",
        steps: [{ title: "First step", text: "" }, { title: "Second step", text: "" }, { title: "Third step", text: "" }],
        layout: "columns",
      };
    case "canvas":
      return {
        ...base,
        type,
        height: { desktop: 420, tablet: null, mobile: null },
        custom: { tablet: false, mobile: false },
        elements: [
          { ...(newElement("text", newId(), { x: 80, y: 80, w: 840, h: 80 }) as TextElement), doc: doc({ text: "Your headline", heading: 2 }), size: 44, font: "heading" },
          { ...(newElement("text", newId(), { x: 80, y: 190, w: 560, h: 60 }) as TextElement), doc: doc({ text: "Double-click to write. Drag to move." }) },
        ],
      };
  }
}

const NO_HIDE: Record<Device, boolean> = { desktop: false, tablet: false, mobile: false };

/** A new element at `box` on the desktop layout. */
export function newElement(kind: ElementKind, id: string, box: Box): CanvasElement {
  const base = { id, at: { desktop: box, tablet: null, mobile: null }, hide: { ...NO_HIDE }, effect: "none" as Effect, opacity: 100, rotate: 0, shadow: false, link: "" };
  switch (kind) {
    case "text":
      return {
        ...base, kind, doc: null, font: "body", size: 18, sizeMobile: null, weight: 400, lineHeight: 1.4,
        letterSpacing: 0, color: "theme:deep", fill: null, padding: 0, radius: CORNER,
      };
    case "image":
      return { ...base, kind, imageKey: null, alt: "", fit: "cover", radius: CORNER, border: null, borderWidth: 0 };
    case "button":
      return { ...base, kind, label: "Register", href: "/tickets", variant: "filled", color: "theme:main", textColor: "theme:white", font: "body", size: 17 };
    case "shape":
      return { ...base, kind, shape: "rect", fill: "theme:soft", fillTo: null, stroke: null, strokeWidth: 0, radius: CORNER };
  }
}

// ---------------------------------------------------------------------------------------------
// Cleaning what's stored or posted. Anything unexpected is dropped or set back to a default.

const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;
const num = (value: unknown, min: number, max: number, fallback: number) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : fallback;
};
/** No box on the site has square corners: a text box, picture or shape is rounded at least MIN_CORNER, CORNER unless set. */
export const CORNER = 8;
export const MIN_CORNER = 4;
const corner = (value: unknown, max: number) => {
  const r = num(value, 0, max, CORNER);
  return r < MIN_CORNER ? CORNER : r;
};
const bool = (value: unknown) => value === true;
const imageKey = (value: unknown) => (typeof value === "string" && MEDIA_KEY.test(value) ? value : null);
const color = (value: unknown, fallback: ColorRef) => cleanColor(value, fallback) ?? fallback;
const optionalColor = (value: unknown) => (value === null || value === "" ? null : cleanColor(value, null));
const obj = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const docOf = (value: unknown): RichDoc | null => (value && typeof value === "object" ? cleanRichText(value) : null);
const FONT_CHOICES = ["heading", "body", ...FONTS.map((f) => f.key)] as readonly FontChoice[];
const EFFECT_VALUES = EFFECTS.map((e) => e.value);

export function cleanBackground(value: unknown): Background {
  // Pages saved before designed backgrounds stored one of the starting styles by name.
  if (typeof value === "string") return { kind: pick(value, ["plain", "tint", "dark"] as const, "plain") };
  const v = obj(value);
  const ink = pick(v.ink, ["dark", "light"] as const, "dark");
  switch (v.kind) {
    case "color":
      return { kind: "color", color: color(v.color, "theme:soft"), ink };
    case "gradient":
      return { kind: "gradient", from: color(v.from, "theme:deep"), to: color(v.to, "theme:main"), angle: num(v.angle, 0, 360, 180), ink };
    case "image":
      return {
        kind: "image",
        imageKey: imageKey(v.imageKey),
        overlay: color(v.overlay, "theme:night"),
        overlayOpacity: num(v.overlayOpacity, 0, 90, 30),
        fixed: bool(v.fixed),
        ink,
      };
    case "night":
      return { kind: "night" };
    default:
      return { kind: pick(v.kind, ["plain", "tint", "dark"] as const, "plain") };
  }
}

/** Plain text kept with its line breaks, which mark paragraphs and bullets. */
const lines = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");

function cleanBox(value: unknown, device: Device): Box | null {
  const v = obj(value);
  if (!Object.keys(v).length) return null;
  const width = DESIGN_WIDTH[device];
  const w = num(v.w, 4, width * 2, 200);
  return {
    x: num(v.x, -width, width * 2, 0),
    y: num(v.y, -2000, CANVAS_HEIGHT_MAX, 0),
    w,
    h: num(v.h, 1, CANVAS_HEIGHT_MAX, 40),
  };
}

/** Only page links, https:// and mailto: addresses can be links, as in rich text. */
const link = (value: unknown) => safeHref(str(value, 2000)) ?? "";

function cleanElement(value: unknown): CanvasElement | null {
  const v = obj(value);
  if (typeof v.id !== "string" || !ID.test(v.id)) return null;
  const at = obj(v.at);
  const desktop = cleanBox(at.desktop, "desktop");
  if (!desktop) return null;
  const hide = obj(v.hide);
  const base = {
    id: v.id,
    at: { desktop, tablet: cleanBox(at.tablet, "tablet"), mobile: cleanBox(at.mobile, "mobile") },
    hide: { desktop: bool(hide.desktop), tablet: bool(hide.tablet), mobile: bool(hide.mobile) },
    effect: pick(v.effect, EFFECT_VALUES, "none"),
    opacity: num(v.opacity, 0, 100, 100),
    rotate: num(v.rotate, -180, 180, 0),
    shadow: bool(v.shadow),
    link: link(v.link),
  };
  switch (v.kind) {
    case "text":
      return {
        ...base,
        kind: "text",
        doc: docOf(v.doc),
        font: pick(v.font, FONT_CHOICES, "body"),
        size: num(v.size, 8, 200, 18),
        sizeMobile: v.sizeMobile === null || v.sizeMobile === undefined ? null : num(v.sizeMobile, 8, 120, 18),
        weight: num(v.weight, 100, 900, 400),
        lineHeight: num(v.lineHeight, 0.8, 3, 1.4),
        letterSpacing: num(v.letterSpacing, -10, 50, 0),
        color: color(v.color, "theme:deep"),
        fill: optionalColor(v.fill),
        padding: num(v.padding, 0, 120, 0),
        radius: corner(v.radius, 500),
      };
    case "image":
      return {
        ...base,
        kind: "image",
        imageKey: imageKey(v.imageKey),
        alt: str(v.alt, 300),
        fit: pick(v.fit, ["cover", "contain"] as const, "cover"),
        radius: corner(v.radius, 1000),
        border: optionalColor(v.border),
        borderWidth: num(v.borderWidth, 0, 40, 0),
      };
    case "button":
      return {
        ...base,
        kind: "button",
        label: str(v.label, 60),
        href: link(v.href),
        variant: pick(v.variant, ["filled", "outline", "text"] as const, "filled"),
        color: color(v.color, "theme:main"),
        textColor: color(v.textColor, "theme:white"),
        font: pick(v.font, FONT_CHOICES, "body"),
        size: num(v.size, 10, 60, 17),
      };
    case "shape":
      return {
        ...base,
        kind: "shape",
        shape: pick(v.shape, ["rect", "ellipse", "line"] as const, "rect"),
        fill: optionalColor(v.fill),
        fillTo: optionalColor(v.fillTo),
        stroke: optionalColor(v.stroke),
        strokeWidth: num(v.strokeWidth, 0, 40, 0),
        radius: corner(v.radius, 1000),
      };
    default:
      return null;
  }
}

/** Rebuilds one section, or null when it isn't one the site knows. */
function cleanSection(value: unknown): Section | null {
  const s = obj(value);
  if (typeof s.id !== "string" || !ID.test(s.id)) return null;
  const base = {
    id: s.id,
    background: cleanBackground(s.background),
    effect: pick(s.effect, EFFECT_VALUES, "none"),
    ...(s.joinAbove === true ? { joinAbove: true } : {}),
  };
  switch (s.type) {
    case "event":
      return { ...base, type: "event" };
    case "text":
      return { ...base, type: "text", doc: docOf(s.doc) };
    case "image":
      return {
        ...base,
        type: "image",
        imageKey: imageKey(s.imageKey),
        alt: str(s.alt, 300),
        caption: str(s.caption, 300),
        size: pick(s.size, ["medium", "full"] as const, "medium"),
      };
    case "imageText":
      return {
        ...base,
        type: "imageText",
        imageKey: imageKey(s.imageKey),
        alt: str(s.alt, 300),
        doc: docOf(s.doc),
        imageSide: pick(s.imageSide, ["left", "right"] as const, "left"),
      };
    case "columns": {
      const columns = (Array.isArray(s.columns) ? s.columns : []).slice(0, 3).map(docOf);
      while (columns.length < 2) columns.push(null);
      return { ...base, type: "columns", columns };
    }
    case "buttons": {
      const raw = (Array.isArray(s.buttons) ? s.buttons : []).slice(0, BUTTONS_MAX).map(obj);
      const buttons = raw
        .map((b) => ({ label: str(b.label, 60), href: link(b.href), style: pick(b.style, ["primary", "secondary"] as const, "primary") }))
        .filter((b) => b.label && b.href);
      return { ...base, type: "buttons", buttons, align: pick(s.align, ["left", "center"] as const, "left") };
    }
    case "dock": {
      const raw = (Array.isArray(s.bottles) ? s.bottles : []).slice(0, DOCK_BOTTLES).map(obj);
      const bottles = Array.from({ length: DOCK_BOTTLES }, (_, i) => ({
        title: str(raw[i]?.title, BOTTLE_TITLE_MAX),
        message: lines(raw[i]?.message, BOTTLE_MESSAGE_MAX),
      }));
      return { ...base, type: "dock", sign: lines(s.sign, SIGN_MAX), bottles };
    }
    case "steps": {
      const steps = (Array.isArray(s.steps) ? s.steps : [])
        .slice(0, STEPS_MAX)
        .map(obj)
        .map((step) => ({ title: str(step.title, STEP_TITLE_MAX), text: lines(step.text, STEP_TEXT_MAX) }));
      return { ...base, type: "steps", heading: str(s.heading, TITLE_MAX), steps, layout: pick(s.layout, ["columns", "list"] as const, "columns") };
    }
    case "canvas": {
      const height = obj(s.height);
      const custom = obj(s.custom);
      const optionalHeight = (value: unknown) => (value === null || value === undefined ? null : num(value, 40, CANVAS_HEIGHT_MAX, 400));
      return {
        ...base,
        type: "canvas",
        height: { desktop: num(height.desktop, 40, CANVAS_HEIGHT_MAX, 400), tablet: optionalHeight(height.tablet), mobile: optionalHeight(height.mobile) },
        custom: { tablet: bool(custom.tablet), mobile: bool(custom.mobile) },
        elements: (Array.isArray(s.elements) ? s.elements : []).slice(0, ELEMENTS_MAX).map(cleanElement).filter((e) => e !== null),
      };
    }
    default:
      return null;
  }
}

/** Cleans sections read back from the database or posted from the editor, dropping anything malformed. */
export function cleanStoredSections(value: unknown): Section[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, SECTIONS_MAX).map(cleanSection).filter((s) => s !== null);
}

export type PageErrors = Partial<Record<"title" | "slug" | "menuLabel" | "sections", string>> & {
  /** Problems inside a section, by its id. */
  section?: Record<string, string>;
};

/** A page's settings as posted, cleaned without checking them, for a draft. */
export function cleanMeta(value: unknown, isHome: boolean): PageMeta {
  const m = obj(value);
  return {
    title: str(m.title, TITLE_MAX),
    slug: isHome ? "home" : str(m.slug, 60).toLowerCase(),
    menuLabel: str(m.menuLabel, MENU_LABEL_MAX),
    inMenu: isHome ? false : bool(m.inMenu),
    published: isHome ? true : bool(m.published),
  };
}

/** The editor's `page` field: its settings and sections. Null when it can't be read. */
export function parsePagePost(value: unknown): { meta: unknown; sections: unknown } | null {
  try {
    const parsed = JSON.parse(String(value ?? ""));
    return parsed && typeof parsed === "object" ? { meta: parsed.meta, sections: parsed.sections } : null;
  } catch {
    return null;
  }
}

/**
 * Reads a page posted from the editor to publish it. `isHome` keeps the front page's address and
 * keeps it published. Returns the page, or the problems to fix.
 */
export function readPageForm(
  form: { get(name: string): unknown },
  isHome: boolean,
): { ok: true; meta: PageMeta; sections: Section[] } | { ok: false; errors: PageErrors } {
  const posted = parsePagePost(form.get("page"));
  if (!posted) return { ok: false, errors: { sections: "The page couldn't be read. Reload it and try again." } };
  const errors: PageErrors = {};
  const m = obj(posted.meta);
  const title = str(m.title, 1000);
  if (!title) errors.title = "Give the page a title.";
  else if ([...title].length > TITLE_MAX) errors.title = `Keep the title to ${TITLE_MAX} characters.`;
  const slug = isHome ? "home" : str(m.slug, 100).toLowerCase();
  if (!isHome) {
    if (!SLUG.test(slug)) errors.slug = "Use lowercase letters, numbers and dashes, such as our-history.";
    else if (RESERVED_SLUGS.has(slug)) errors.slug = "Another part of the site uses that address. Choose another.";
  }
  const menuLabel = str(m.menuLabel, 1000);
  if ([...menuLabel].length > MENU_LABEL_MAX) errors.menuLabel = `Keep the menu name to ${MENU_LABEL_MAX} characters.`;

  const raw = Array.isArray(posted.sections) ? posted.sections : [];
  if (raw.length > SECTIONS_MAX) errors.sections = `Keep the page to ${SECTIONS_MAX} sections.`;
  // A button with a label but no safe link would vanish on save, so it's pointed out instead.
  for (const s of raw.slice(0, SECTIONS_MAX).map(obj)) {
    if (typeof s.id !== "string") continue;
    const badButton = (label: unknown, href: unknown) => (str(label, 60) || str(href, 2000)) && (!str(label, 60) || !safeHref(str(href, 2000)));
    if (s.type === "buttons" && (Array.isArray(s.buttons) ? s.buttons : []).map(obj).some((b) => badButton(b.label, b.href))) {
      (errors.section ??= {})[s.id] = "Each button needs a label and a link starting with https://, mailto: or /.";
    }
    if (s.type === "canvas" && (Array.isArray(s.elements) ? s.elements : []).map(obj).some((e) => e.kind === "button" && badButton(e.label, e.href))) {
      (errors.section ??= {})[s.id] = "Each button needs a label and a link starting with https://, mailto: or /.";
    }
    if (s.type === "canvas" && Array.isArray(s.elements) && s.elements.length > ELEMENTS_MAX) {
      (errors.section ??= {})[s.id] = `Keep a free layout section to ${ELEMENTS_MAX} elements.`;
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    meta: {
      title,
      slug,
      menuLabel,
      inMenu: isHome ? false : bool(m.inMenu),
      published: isHome ? true : bool(m.published),
    },
    sections: cleanStoredSections(raw),
  };
}

/** The page's address on the site. */
export function pagePath(slug: string) {
  return slug === "home" ? "/" : `/${slug}`;
}

/**
 * How a page looks around its sections: "dock" when it opens on the full-screen dock, "night"
 * when it opens on the dock-at-night background, otherwise ordinary. The site's menu turns white
 * over the dark ones, and a page that is only the dock has no footer, so it fills the screen.
 */
export function pageLook(sections: Section[]): "dock" | "night" | null {
  const first = sections[0];
  if (!first) return null;
  if (first.type === "dock") return "dock";
  return first.background.kind === "night" ? "night" : null;
}

/** A block of plain text an admin wrote: a paragraph, or bullets from lines starting with "- ". */
export type PlainBlock = { kind: "p"; text: string } | { kind: "ul"; items: string[] };

/**
 * Plain text as paragraphs and bullet lists: a blank line starts a new paragraph, a line starting
 * with "- " (or "• ") is a bullet, and other single line breaks stay as line breaks in the text.
 */
export function plainBlocks(text: string): PlainBlock[] {
  const blocks: PlainBlock[] = [];
  for (const chunk of text.replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    let words: string[] = [];
    let items: string[] = [];
    const flushWords = () => {
      if (words.length) blocks.push({ kind: "p", text: words.join("\n") });
      words = [];
    };
    const flushItems = () => {
      if (items.length) blocks.push({ kind: "ul", items });
      items = [];
    };
    for (const raw of chunk.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const bullet = /^[-•]\s+(.*)$/.exec(line);
      if (bullet) {
        flushWords();
        items.push(bullet[1]!);
      } else {
        flushItems();
        words.push(line);
      }
    }
    flushWords();
    flushItems();
  }
  return blocks;
}
