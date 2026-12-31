/**
 * The home page's lake at night (components/dock-scene.tsx): where things are in its photo, and
 * how the photo and the sign fit any screen. Everything here is in the photo's own pixels
 * (public/images/dock/home.jpg, and home-phone.jpg on a screen held upright) unless it says screen.
 */

export const DOCK_PHOTO = { src: "/images/dock/home.jpg", w: 1672, h: 941 } as const;
/**
 * The lake moving: a short loop made from the photo, and where it lies on it, short of the photo's
 * sides. What fills them: the video's own edge, mirrored, for a sliver of water, or the still photo,
 * fading into the video, for wider strips with the dock's posts in them.
 */
export type LakeVideo = { src: string; x: number; y: number; w: number; h: number; sides: "mirror" | "photo" };
export const DOCK_VIDEO: LakeVideo = { src: "/images/dock/home-loop.mp4", x: 13.9, y: 0, w: 1645, h: 941, sides: "mirror" };
export const DOCK_PHONE_VIDEO: LakeVideo = { src: "/images/dock/home-phone-loop.mp4", x: 78, y: -1, w: 866, h: 1538, sides: "photo" };
/** The lake's sound. It loops between `start` and `end`, in seconds; the file runs a little past both, so players that pad it leave no gap. `volume` is out of 1. */
export const LAKE_SOUND = { src: "/images/dock/home-loop.m4a", start: 0.5, end: 9.5, volume: 0.45 } as const;
/** A bottle coming out of the water. Soft, like the dive, since nobody asked for either. */
export const BOTTLE_SOUND = { src: "/images/dock/bottle.m4a", volume: 0.3375 } as const;
/** Diving in: a run-up, then the splash, `splash` seconds into the recording. Kept low, since a loud splash startles people. */
export const DIVE_SOUND = { src: "/images/dock/dive.m4a", splash: 0.35, volume: 0.17 } as const;
/** Phones and upright tablets, as a media query: the lake rests lighter there, its sounds are quieter and messages come on a paper scroll. */
export const HANDHELD = "(max-aspect-ratio: 115/100), (max-height: 500px)";
/** How loud the sounds are on those screens, next to a computer. */
export const HANDHELD_VOLUME = 0.7;
export const PAPER = "/images/dock/paper.png";
export const SCROLL_PAPER = "/images/dock/scroll-paper.png";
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
/** The wide photo's sign grows downward, never wider, up to this much taller than the photo's. */
const SIGN_GROWS = 1.45;
/** Room kept for Learn More and Register on the dock, with a gap above and below them, on screen. */
const CTA_ROOM = 88;

/** One of the two photos of the lake, and where everything is in it. Which one shows goes by the screen's shape. */
export type LakeScene = {
  photo: { src: string; w: number; h: number };
  /** The photo moving, if it has a video. */
  video?: LakeVideo;
  /** The sign in the photo, and its frame and the space inside that, as SIGN_CUT, SIGN_EDGE and SIGN_PAD. */
  sign: { cut: readonly [number, number, number, number]; edge: readonly [number, number, number, number]; pad: readonly [number, number, number, number] };
  moon: readonly [x: number, y: number, r: number];
  title: { x: number; y: number; size: number };
  water: number;
  bottles: readonly BottleSpot[];
  cave: readonly [number, number];
  caveOpen: readonly [number, number, number, number];
  caveSpot: { w: number; h: number };
  /** How wide the cave's knot is. */
  knot: number;
};

const WIDE_SCENE: LakeScene = {
  photo: DOCK_PHOTO,
  video: DOCK_VIDEO,
  sign: { cut: SIGN_CUT, edge: SIGN_EDGE, pad: SIGN_PAD },
  moon: [...MOON, 62],
  title: TITLE,
  water: WATER,
  bottles: BOTTLE_SPOTS,
  cave: CAVE,
  caveOpen: CAVE_OPEN,
  caveSpot: CAVE_SPOT,
  knot: 86,
};

/** The upright photo: the sign stands in the middle of the dock, with the cave above it at the right. */
const TALL_SCENE: LakeScene = {
  photo: { src: "/images/dock/home-phone.jpg", w: 1024, h: 1536 },
  video: DOCK_PHONE_VIDEO,
  sign: { cut: [133, 917, 758, 361], edge: [40, 47, 38, 47], pad: [16, 20, 16, 20] },
  moon: [520, 214, 56],
  title: { x: 512, y: 560, size: 92 },
  water: 568,
  bottles: [bottleAt(200, 730, 0.2, false, 0), bottleAt(440, 795, 0.22, true, 2.1), bottleAt(565, 685, 0.17, false, 4.2)],
  cave: [834, 758],
  caveOpen: [832, 746, 150, 82],
  caveSpot: { w: 290, h: 170 },
  knot: 84,
};
/** The photo's width an upright screen always shows, the sign and a little beside it. */
const TALL_SHOWN = 790;

export const lakeScene = (mode: SignMode): LakeScene => (mode === "tall" ? TALL_SCENE : WIDE_SCENE);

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

/**
 * Diving in to register: the view glides across the lake to the cave (`near`), then rushes
 * through its opening (`through`). Upright, the cave sits lower on screen, so the dock and its sign
 * below it slip out of view.
 */
export function diveFrame(scene: LakeScene, w: number, h: number, to: "near" | "through"): Frame {
  const [ix, iy] = scene.cave;
  const sy = scene === TALL_SCENE ? 0.63 : 0.5;
  return frameOf(w, h, to === "near" ? { ix, iy: iy - 10, z: 2.6, sx: 0.5, sy } : { ix, iy, z: 5.5, sx: 0.5, sy }, scene.photo);
}

/**
 * A frame part of the way (0 to 1) from one to another on a screen `w` by `h`: the photo point at
 * the screen's center moves straight to the next one as the scale grows, so if both ends cover the
 * screen, every frame between them does.
 */
export function frameBetween(a: Frame, b: Frame, w: number, h: number, p: number): Frame {
  const mix = (from: number, to: number) => from + (to - from) * p;
  const scale = mix(a.scale, b.scale);
  const ix = mix((w / 2 - a.x) / a.scale, (w / 2 - b.x) / b.scale);
  const iy = mix((h / 2 - a.y) / a.scale, (h / 2 - b.y) / b.scale);
  return { scale, x: w / 2 - ix * scale, y: h / 2 - iy * scale };
}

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
 * How the sign is shown. "photo" is the wide photo, whose sign grows downward. A screen held
 * upright ("tall") has its own photo, whose sign grows downward over the dock, clear of the cave and the bottles.
 */
export type SignMode = "photo" | "tall";

export const signMode = (w: number, h: number): SignMode => (w / h < 1.15 ? "tall" : "photo");

/**
 * The camera for the wide lake. It trims the empty sky: zoomed
 * in a little (less on narrower screens, so the cave stays in view), the photo sits on the screen's
 * bottom edge, losing up to 120 photo pixels at the top and about 90 at the left (the sign starts at 106).
 */
export function homeCamera(w: number, h: number): Camera {
  const z = w / h >= 1.7 ? 1.08 : 1.04;
  const scale = Math.max(w / DOCK_PHOTO.w, h / DOCK_PHOTO.h) * z;
  const y = Math.max(h - DOCK_PHOTO.h * scale, -120 * scale);
  return { ix: (0.5 * w) / scale + 90, iy: (0.5 * h - y) / scale, z, sx: 0.5, sy: 0.5 };
}

/**
 * The lake at rest. The upright photo covers the screen unless that would crop its sign: a long,
 * narrow phone shows it whole across, standing on the screen's foot, with sky above it (`y` is
 * then past 0, and the scene carries the sky up over the gap). A squarer screen crops it, from
 * the top as little as keeps the sign and the buttons under it in view.
 */
export function homeFrame(mode: SignMode, w: number, h: number): Frame {
  if (mode === "photo") return frameOf(w, h, homeCamera(w, h));
  const { photo, sign } = TALL_SCENE;
  const scale = Math.max(w / photo.w, Math.min(h / photo.h, w / TALL_SHOWN));
  const foot = h - photo.h * scale;
  return {
    scale,
    x: w / 2 - (sign.cut[0] + sign.cut[2] / 2) * scale,
    y: foot >= 0 ? foot : Math.max(foot, Math.min(0, h - CTA_ROOM - (sign.cut[1] + sign.cut[3]) * scale)),
  };
}

/**
 * Where the sign sits on screen: its left edge, width and top in the photo, the tallest it may grow
 * downward, and `k`, how much the cut is scaled.
 */
export type SignPlace = { mode: SignMode; left: number; width: number; top: number; maxHeight: number; k: number };

export function signPlace(frame: Frame, mode: SignMode, h: number): SignPlace {
  const { cut } = lakeScene(mode).sign;
  const k = frame.scale;
  const [left, top] = onScreen(frame, cut[0], cut[1]);
  const room = h - top - CTA_ROOM;
  return { mode, left, width: cut[2] * k, top, k, maxHeight: mode === "photo" ? Math.min(room, cut[3] * k * SIGN_GROWS) : room };
}

/** The sign's text size: as large as fits, between these, in pixels. */
export function signFontRange(place: SignPlace): { min: number; max: number } {
  const min = 11.5;
  return { min, max: Math.max(min, Math.min(15.5, place.width / 38)) };
}

/** The sign's height for words that need `need` pixels: never shorter than the photo's sign, nor past `maxHeight`. */
export function signHeight(place: SignPlace, need: number): number {
  const { cut, edge, pad } = lakeScene(place.mode).sign;
  const frame = (edge[0] + edge[2] + pad[0] + pad[2]) * place.k;
  return Math.min(place.maxHeight, Math.max(cut[3] * place.k, need + frame));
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
