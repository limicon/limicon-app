import type { CSSProperties } from "react";

import { IMAGE_KEY, mediaUrl } from "~/lib/media";

/**
 * The banner across the top of a member's profile: an uploaded photo, one solid color, or a
 * two-color gradient. The profile's text sits below the banner, never on it, so any color will do.
 * Shared by the editor, its form check and the profile page.
 */
export type ProfileBackground = { photoKey: string; position: PhotoPosition } | { colors: [string] | [string, string] } | null;

/**
 * Which part of a photo shows when it's trimmed to fit the banner, as CSS background-position
 * percentages: 0 shows the left or top edge, 100 the right or bottom, 50 the middle.
 */
export type PhotoPosition = { x: number; y: number };
export const CENTERED: PhotoPosition = { x: 50, y: 50 };

const percent = (value: unknown) => {
  const n = value === null || value === "" ? NaN : Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 50;
};

/** The banner's shape, the same in the editor and on the profile, so dragging shows what members will see. */
export const BANNER_CLASS = "aspect-[3/1] w-full rounded-xl";

export type BackgroundKind = "none" | "photo" | "color" | "gradient";

/** A color as `<input type="color">` gives it: `#` and six lower-case hex digits. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/;

/** Suggestions in the editor, drawn from Limicon's palette; members may also pick their own. */
export const SOLID_PRESETS = ["#15383f", "#f3e6d7", "#0b4f8a", "#1b4d2b", "#8e2a6b", "#b3361e", "#ffd56b", "#d9d2f5"];
export const GRADIENT_PRESETS: [string, string][] = [
  ["#8e2a6b", "#b3361e"],
  ["#0b4f8a", "#0f6b6b"],
  ["#1b4d2b", "#4a6b1e"],
  ["#2b1b5e", "#6b2f8a"],
  ["#fbd3e0", "#d9d2f5"],
  ["#ffe9a8", "#ffc7a3"],
  ["#15383f", "#9db5b9"],
  ["#101b3d", "#4a5a8c"],
];

const color = (value: unknown) => {
  const hex = String(value ?? "").trim().toLowerCase();
  return HEX_COLOR.test(hex) ? hex : null;
};

/** Reads the editor's background fields: a background to save, or an error to show. */
export function parseBackground(form: FormData): { background: ProfileBackground; error?: string } {
  const kind = String(form.get("backgroundKind") ?? "none");
  if (kind === "photo") {
    const photoKey = String(form.get("backgroundPhotoKey") ?? "").trim();
    if (!photoKey) return { background: null, error: "Upload a photo, or choose another background." };
    if (!IMAGE_KEY.test(photoKey)) return { background: null, error: "Upload the photo again." };
    return { background: { photoKey, position: { x: percent(form.get("backgroundPhotoX")), y: percent(form.get("backgroundPhotoY")) } } };
  }
  if (kind === "color" || kind === "gradient") {
    const first = color(form.get("backgroundColor1"));
    const second = kind === "gradient" ? color(form.get("backgroundColor2")) : first;
    if (!first || !second) return { background: null, error: "Choose a color." };
    return { background: { colors: kind === "gradient" ? [first, second] : [first] } };
  }
  return { background: null };
}

/** Which kind the editor opens on. */
export const backgroundKind = (background: ProfileBackground): BackgroundKind =>
  !background ? "none" : "photoKey" in background ? "photo" : background.colors.length === 2 ? "gradient" : "color";

/** The background as database columns: the photo and its position, or the colors. */
export function backgroundColumns(background: ProfileBackground) {
  const photo = background && "photoKey" in background ? background : null;
  return {
    photoKey: photo?.photoKey ?? null,
    photoX: photo ? photo.position.x : null,
    photoY: photo ? photo.position.y : null,
    colors: background && "colors" in background ? background.colors : null,
  };
}

/** The background from its database columns, ignoring anything malformed. */
export function backgroundFromColumns(photoKey: string | null, colors: string[] | null, photoX: number | null = null, photoY: number | null = null): ProfileBackground {
  if (photoKey && IMAGE_KEY.test(photoKey)) return { photoKey, position: { x: percent(photoX), y: percent(photoY) } };
  const valid = (colors ?? []).filter((c) => HEX_COLOR.test(c));
  if (valid.length === 1) return { colors: [valid[0]!] };
  if (valid.length === 2) return { colors: [valid[0]!, valid[1]!] };
  return null;
}

/** The CSS that draws the background. */
export function backgroundStyle(background: ProfileBackground): CSSProperties | undefined {
  if (!background) return undefined;
  if ("photoKey" in background) {
    const { x, y } = background.position;
    return { backgroundImage: `url("${mediaUrl(background.photoKey)}")`, backgroundSize: "cover", backgroundPosition: `${x}% ${y}%` };
  }
  const [first, second] = background.colors;
  return second ? { backgroundImage: `linear-gradient(135deg, ${first}, ${second})` } : { backgroundColor: first };
}

/**
 * Where a photo moves when dragged by (dx, dy) pixels in a frame it covers. `overflow` is how far
 * the trimmed photo reaches past the frame on each axis, in pixels; dragging right shows more of
 * the left, so the position moves the other way. An axis with nothing trimmed stays put.
 */
export function dragPosition(start: PhotoPosition, dx: number, dy: number, overflow: { x: number; y: number }): PhotoPosition {
  const move = (from: number, delta: number, extra: number) => (extra > 0.5 ? percent(from - (delta / extra) * 100) : from);
  return { x: move(start.x, dx, overflow.x), y: move(start.y, dy, overflow.y) };
}

/** How far a photo scaled to cover a frame reaches past it on each axis, in pixels. */
export function coverOverflow(photo: { width: number; height: number }, frame: { width: number; height: number }) {
  const scale = Math.max(frame.width / photo.width, frame.height / photo.height);
  return { x: photo.width * scale - frame.width, y: photo.height * scale - frame.height };
}
