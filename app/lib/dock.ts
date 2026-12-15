/**
 * The home page's dock at night (components/dock-scene.tsx): where things are in its photo, and
 * how the photo and the sign fit any screen. Everything here is in the photo's own pixels
 * (public/images/dock/dock-night.jpg) unless it says screen.
 */

export const DOCK_PHOTO = { src: "/images/dock/dock-night.jpg", w: 1670, h: 942 } as const;
export const SIGN_WOOD = "/images/dock/sign.jpg";
export const PAPER = "/images/dock/paper.png";

/** The three bottles on the water, left to right: their hit area's center and size, and the cork that glows. */
export const BOTTLE_SPOTS = [
  { x: 935, y: 497, w: 80, h: 100, cork: [917, 462] },
  { x: 1043, y: 512, w: 80, h: 100, cork: [1020, 476] },
  { x: 1137, y: 515, w: 80, h: 100, cork: [1112, 484] },
] as const;

/** The sign's whole board, and the paper on it where the words go: x, y, width, height. */
export const SIGN_BOARD = [80, 113, 730, 506] as const;
export const SIGN_PAPER = [150, 200, 592, 346] as const;

/** LIMICON above the cave mouth, which glows and is the way in to register. */
export const LIMICON_SPOT = { x: 1403, y: 425, w: 420, h: 230 } as const;

/** A camera puts photo point (ix, iy) at screen fraction (sx, sy), zoomed z times past just covering the screen. */
export type Camera = { ix: number; iy: number; z: number; sx: number; sy: number };

/** Where the photo is drawn: its scale and top-left corner on screen. */
export type Frame = { scale: number; x: number; y: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The photo covering a screen `w` by `h` as the camera frames it, never leaving a gap at an edge. */
export function frameOf(w: number, h: number, cam: Camera): Frame {
  const scale = Math.max(w / DOCK_PHOTO.w, h / DOCK_PHOTO.h) * cam.z;
  return {
    scale,
    x: clamp(cam.sx * w - cam.ix * scale, w - DOCK_PHOTO.w * scale, 0),
    y: clamp(cam.sy * h - cam.iy * scale, h - DOCK_PHOTO.h * scale, 0),
  };
}

/** A photo point on screen. */
export function onScreen(frame: Frame, x: number, y: number): [number, number] {
  return [frame.x + x * frame.scale, frame.y + y * frame.scale];
}

/**
 * How the sign is shown. "photo" writes on the photo's own sign. Where that would be too small to
 * read, the sign becomes a wooden panel of its own: "tall" (a phone held upright) puts it along the
 * bottom with the bottles above it; "side" (a short, wide screen) puts it over the photo's sign.
 */
export type SignMode = "photo" | "tall" | "side";

export function signMode(w: number, h: number): SignMode {
  const scale = Math.max(w / DOCK_PHOTO.w, h / DOCK_PHOTO.h);
  const x = clamp(0.5 * w - 836 * scale, w - DOCK_PHOTO.w * scale, 0);
  if (SIGN_PAPER[2] * scale >= 400 && SIGN_PAPER[3] * scale >= 236 && x + 62 * scale >= 0) return "photo";
  return w / h < 1.15 ? "tall" : "side";
}

/** From the first bottle's left edge to the end of LIMICON's letters: what an upright screen wants in view. */
const BOTTLES_TO_LIMICON = [880, 1535] as const;

/**
 * The camera for the dock: centered, or on a screen held upright, the bottles and LIMICON
 * together where they fit (a tablet), else the bottles alone (a phone, whose menu keeps Register).
 */
export function homeCamera(mode: SignMode, w?: number, h?: number): Camera {
  if (mode !== "tall") return { ix: 836, iy: 470, z: 1, sx: 0.5, sy: 0.5 };
  const [left, right] = BOTTLES_TO_LIMICON;
  const seen = w && h ? w / Math.max(w / DOCK_PHOTO.w, h / DOCK_PHOTO.h) : 0;
  return { ix: seen >= right - left ? (left + right) / 2 : 1040, iy: 470, z: 1, sx: 0.5, sy: 0.5 };
}

/** Where the sign sits on screen. A panel is as tall as its words need, up to `maxHeight`. */
export type SignPlace =
  | { mode: "photo"; left: number; top: number; width: number; height: number }
  | { mode: "tall"; left: number; bottom: number; width: number; maxHeight: number }
  | { mode: "side"; left: number; top: number; width: number; maxHeight: number; minHeight: number };

export function signPlace(frame: Frame, mode: SignMode, w: number, h: number): SignPlace {
  if (mode === "photo") {
    const [left, top] = onScreen(frame, SIGN_PAPER[0], SIGN_PAPER[1]);
    return { mode, left, top, width: SIGN_PAPER[2] * frame.scale, height: SIGN_PAPER[3] * frame.scale };
  }
  if (mode === "tall") {
    const bottom = 58;
    const top = Math.max(70, Math.min(Math.round(h * 0.6), h - bottom - 250));
    return { mode, left: 10, bottom, width: w - 20, maxHeight: h - bottom - top };
  }
  const [bx, by] = onScreen(frame, SIGN_BOARD[0], SIGN_BOARD[1]);
  const bw = SIGN_BOARD[2] * frame.scale;
  const bh = SIGN_BOARD[3] * frame.scale;
  const width = Math.min(Math.max(bw + 8, Math.min(460, w * 0.5)), w - 24);
  const top = Math.max(64, by - 4);
  const maxHeight = h - top - 12;
  return {
    mode,
    left: clamp(bx + bw / 2 - width / 2, 12, w - 12 - width),
    top,
    width,
    maxHeight,
    minHeight: Math.min(by + bh + 4 - top, maxHeight),
  };
}
