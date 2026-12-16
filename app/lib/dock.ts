/**
 * The home page's lake at night (components/dock-scene.tsx): where things are in its photo, and
 * how the photo and the sign fit any screen. Everything here is in the photo's own pixels
 * (public/images/dock/home.jpg) unless it says screen.
 */

export const DOCK_PHOTO = { src: "/images/dock/home.jpg", w: 1672, h: 941 } as const;
/** The photo's own sign, cut out of it, whose frame stretches around the words. */
export const SIGN_IMAGE = "/images/dock/home-sign.webp";
export const PAPER = "/images/dock/paper.png";
/** A real bottle with its own ripples; its waterline sits at (330, 322) and its cork at (715, 40). */
export const BOTTLE = { src: "/images/dock/bottle.webp", w: 820, h: 460, waterline: [330, 322], cork: [715, 40] } as const;
/** The small knot just inside the cave. */
export const CAVE_KNOT = "/images/dock/cave-knot.png";

/** A bottle on the water: its waterline, how much the cut-out is scaled, whether it faces the other way, and its bob's phase. */
export type BottleSpot = {
  x: number;
  y: number;
  s: number;
  flip: boolean;
  phase: number;
  /** The cork, which glows until the message is read. */
  cork: readonly [number, number];
  /** The hit area's center and size. */
  hit: { x: number; y: number; w: number; h: number };
};

const bottleAt = (x: number, y: number, s: number, flip: boolean, phase: number): BottleSpot => {
  const d = flip ? -1 : 1;
  return {
    x, y, s, flip, phase,
    cork: [x + d * (BOTTLE.cork[0] - BOTTLE.waterline[0]) * s, y - (BOTTLE.waterline[1] - BOTTLE.cork[1]) * s],
    hit: { x: x + d * 90 * s, y: y - 120 * s, w: 700 * s, h: 380 * s },
  };
};

/** The three bottles on the water, left to right. */
export const BOTTLE_SPOTS = [bottleAt(900, 600, 0.13, false, 0), bottleAt(1000, 780, 0.19, true, 2.1), bottleAt(1130, 630, 0.13, false, 4.2)] as const;
/** On a screen held upright, nearer the far shore, so they float above the sign along the bottom. */
export const TALL_BOTTLE_SPOTS = [bottleAt(870, 545, 0.11, false, 0), bottleAt(985, 585, 0.14, true, 2.1), bottleAt(1100, 552, 0.11, false, 4.2)] as const;
/** Their feet, where an upright screen's sign may begin. */
const TALL_BOTTLES_FOOT = 610;

export const bottleSpots = (mode: SignMode): readonly BottleSpot[] => (mode === "tall" ? TALL_BOTTLE_SPOTS : BOTTLE_SPOTS);

/** The knot just inside the underwater cave, which is the way in to register. */
export const CAVE = [1405, 722] as const;
/** The cave's opening: its center and half-width and half-height. The knot's pulse lights it. */
export const CAVE_OPEN = [1405, 712, 255, 145] as const;
/** The way in's hit area around the knot. */
export const CAVE_SPOT = { w: 300, h: 170 } as const;
export const MOON = [1008, 187] as const;
/** LIMICON over the far shore, and the lake's surface, which mirrors it. */
export const TITLE = { x: 1390, y: 494, size: 46 } as const;
export const WATER = 498;

/** The sign in the photo, as cut: x, y, width, height. */
export const SIGN_CUT = [106, 222, 606, 304] as const;
/** The cut's frame (top, right, bottom, left), which the parchment between stretches inside. */
export const SIGN_EDGE = [38, 38, 35, 44] as const;
/** Space between the frame and the words. */
export const SIGN_PAD = [22, 30, 24, 30] as const;
/** The sign grows downward, never wider, up to this much taller than the photo's. */
const SIGN_GROWS = 1.45;

/** The knot's slow pulse, 0 to 1, sharp at the peak. */
export const knotPulse = (t: number) => Math.pow(0.5 + 0.5 * Math.sin(t * 2.2), 3);

/** A camera puts photo point (ix, iy) at screen fraction (sx, sy), zoomed z times past just covering the screen. */
export type Camera = { ix: number; iy: number; z: number; sx: number; sy: number };

/** Where the photo is drawn: its scale and top-left corner on screen. */
export type Frame = { scale: number; x: number; y: number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** The photo covering a screen `w` by `h` as the camera frames it, never leaving a gap at an edge. */
export function frameOf(w: number, h: number, cam: Camera, photo: { w: number; h: number } = DOCK_PHOTO): Frame {
  const scale = Math.max(w / photo.w, h / photo.h) * cam.z;
  return {
    scale,
    x: clamp(cam.sx * w - cam.ix * scale, w - photo.w * scale, 0),
    y: clamp(cam.sy * h - cam.iy * scale, h - photo.h * scale, 0),
  };
}

/** Where the camera dives: toward the cave, then down through its opening. */
export const DIVE_CAMERAS = [
  { ix: CAVE[0], iy: CAVE[1] - 10, z: 2.6, sx: 0.5, sy: 0.5 },
  { ix: CAVE[0], iy: CAVE[1], z: 5.5, sx: 0.5, sy: 0.5 },
] as const;

/** A camera part of the way (0 to 1) from one to another. */
export function between(a: Camera, b: Camera, p: number): Camera {
  const mix = (x: number, y: number) => x + (y - x) * p;
  return { ix: mix(a.ix, b.ix), iy: mix(a.iy, b.iy), z: mix(a.z, b.z), sx: mix(a.sx, b.sx), sy: mix(a.sy, b.sy) };
}

/** A photo point on screen. */
export function onScreen(frame: Frame, x: number, y: number): [number, number] {
  return [frame.x + x * frame.scale, frame.y + y * frame.scale];
}

/**
 * How the sign is shown. "photo" lays the words on the photo's own sign. On a screen held upright
 * ("tall") that sign would be too small to read, so the same sign sits along the bottom, full width.
 */
export type SignMode = "photo" | "tall";

export const signMode = (w: number, h: number): SignMode => (w / h < 1.15 ? "tall" : "photo");

/**
 * The camera for the lake. Upright screens look at the bottles. Wider ones trim the empty sky: zoomed
 * in a little (less on narrower screens, so the cave stays in view), the photo sits on the screen's
 * bottom edge, losing up to 120 photo pixels at the top and about 90 at the left (the sign starts at 106).
 */
export function homeCamera(mode: SignMode, w: number, h: number): Camera {
  if (mode === "tall") return { ix: 960, iy: 600, z: 1.05, sx: 0.5, sy: 0.42 };
  const z = w / h >= 1.7 ? 1.08 : 1.04;
  const scale = Math.max(w / DOCK_PHOTO.w, h / DOCK_PHOTO.h) * z;
  const y = Math.max(h - DOCK_PHOTO.h * scale, -120 * scale);
  return { ix: (0.5 * w) / scale + 90, iy: (0.5 * h - y) / scale, z, sx: 0.5, sy: 0.5 };
}

/**
 * Where the sign sits on screen: its left edge and width, its top ("photo") or how far above the
 * screen's foot it ends ("tall"), the tallest it may grow, and `k`, how much the cut is scaled.
 */
export type SignPlace = { mode: SignMode; left: number; width: number; top: number; bottom: number; maxHeight: number; k: number };

export function signPlace(frame: Frame, mode: SignMode, w: number, h: number): SignPlace {
  if (mode === "photo") {
    const [left, top] = onScreen(frame, SIGN_CUT[0], SIGN_CUT[1]);
    const width = SIGN_CUT[2] * frame.scale;
    return { mode, left, width, top, bottom: 0, maxHeight: Math.min(h - top - 24, SIGN_CUT[3] * frame.scale * SIGN_GROWS), k: frame.scale };
  }
  // Along the bottom, below the bottles, scrolling if the words need more room.
  const width = w - 16;
  // Room below for the Learn More and Dive In buttons.
  const bottom = 76;
  const floor = onScreen(frame, 0, TALL_BOTTLES_FOOT)[1];
  return { mode, left: 8, width, top: 0, bottom, maxHeight: Math.min(h * 0.56, h - bottom - floor), k: width / SIGN_CUT[2] };
}

/** The sign's text size: as large as fits, between these, in pixels. */
export function signFontRange(place: SignPlace): { min: number; max: number } {
  const min = 11.5;
  return { min, max: Math.max(min, Math.min(15.5, place.width / 38)) };
}

/** The sign's height for words that need `need` pixels: never shorter than the photo's sign, nor past `maxHeight`. */
export function signHeight(place: SignPlace, need: number): number {
  const frame = (SIGN_EDGE[0] + SIGN_EDGE[2] + SIGN_PAD[0] + SIGN_PAD[2]) * place.k;
  return Math.min(place.maxHeight, Math.max(SIGN_CUT[3] * place.k, need + frame));
}

/** A patch of photo the night lets through: an ellipse [x, y, rx, ry, strength]. */
export type LitSpot = readonly [number, number, number, number, number];

/**
 * CSS's `saturate(saturate) brightness(brightness)` applied to RGBA pixels in place. The scene
 * dims its pictures once this way rather than with the canvas's own `filter`, which some
 * browsers ignore.
 */
export function tintPixels(data: Uint8ClampedArray, brightness: number, saturate: number): void {
  const s = saturate;
  const m = [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ].map((v) => v * brightness);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    data[i] = m[0]! * r + m[1]! * g + m[2]! * b;
    data[i + 1] = m[3]! * r + m[4]! * g + m[5]! * b;
    data[i + 2] = m[6]! * r + m[7]! * g + m[8]! * b;
  }
}
