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
export function frameOf(w: number, h: number, cam: Camera, photo: { w: number; h: number } = DOCK_PHOTO): Frame {
  const scale = Math.max(w / photo.w, h / photo.h) * cam.z;
  return {
    scale,
    x: clamp(cam.sx * w - cam.ix * scale, w - photo.w * scale, 0),
    y: clamp(cam.sy * h - cam.iy * scale, h - photo.h * scale, 0),
  };
}

/** Where the camera dives: from the dock toward LIMICON, then down through the cave mouth below it. */
export const DIVE_CAMERAS = [
  { ix: 1403, iy: 430, z: 2.6, sx: 0.5, sy: 0.5 },
  { ix: 1403, iy: 470, z: 5.5, sx: 0.5, sy: 0.5 },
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

/** `floor`: a screen height a "tall" panel stays below, such as the foot of the bottles. */
export function signPlace(frame: Frame, mode: SignMode, w: number, h: number, floor = 0): SignPlace {
  if (mode === "photo") {
    const [left, top] = onScreen(frame, SIGN_PAPER[0], SIGN_PAPER[1]);
    return { mode, left, top, width: SIGN_PAPER[2] * frame.scale, height: SIGN_PAPER[3] * frame.scale };
  }
  if (mode === "tall") {
    const bottom = 58;
    const top = Math.max(70, Math.min(Math.max(Math.round(h * 0.6), floor), h - bottom - 250));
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

/** A patch of photo the night lets through: an ellipse [x, y, rx, ry, strength], or a rectangle with "rect" last. */
export type LitSpot = readonly [number, number, number, number, number, ("rect" | undefined)?];

/**
 * One photo of the dock and where things are in it. The wide photo fills most screens; a phone
 * held upright gets the tall one, whose bottles, glow and dock sit one above another.
 */
export type DockView = {
  photo: { src: string; w: number; h: number };
  bottles: readonly { x: number; y: number; w: number; h: number; cork: readonly [number, number] }[];
  /** The bottles' feet: an upright phone's sign panel stays below them. */
  bottlesFoot: number;
  /** LIMICON's hit area, the way in to register. */
  limicon: { x: number; y: number; w: number; h: number };
  /** LIMICON's letters: painted on the photo, or drawn over it at this size where they aren't. */
  word: { x: number; y: number; size: number; drawn: boolean };
  /** The cave mouth's glow, where the dive plunges in. */
  cave: readonly [number, number];
  moon: readonly [number, number, number];
  /** The moon's path on the water. */
  moonPath: readonly [number, number, number, number];
  /** What else the night lets through: the sign and the dock. */
  lit: readonly LitSpot[];
  dive: readonly [Camera, Camera];
  /** Where the camera rests, where homeCamera's choice is for the wide photo. */
  home?: Camera;
};

export const WIDE_VIEW: DockView = {
  photo: DOCK_PHOTO,
  bottles: BOTTLE_SPOTS,
  bottlesFoot: 560,
  limicon: LIMICON_SPOT,
  word: { x: 1403, y: 378, size: 0, drawn: false },
  cave: [1405, 478],
  moon: [911, 88, 78],
  moonPath: [905, 500, 46, 230],
  // The sign's paper glows most, its wooden frame and post less, a little under the dock.
  // Overlapping spots add up (the board and paper make 0.8). The dock narrows past x 1540,
  // and it lights the foot of the post.
  lit: [
    [...SIGN_BOARD, 0.43, "rect"], [120, 155, 650, 415, 0.37, "rect"], // the sign's wood, then its paper
    [420, 35, 90, 78, 0.43, "rect"], [420, 619, 90, 136, 0.43, "rect"], // its post
    [0, 755, 1540, 28, 0.65, "rect"], [0, 783, 1670, 159, 0.65, "rect"], // the dock
  ],
  dive: DIVE_CAMERAS,
};

/** The tall photo has no sign (the panel is the sign) and no painted LIMICON: it's drawn above the glow. */
export const TALL_VIEW: DockView = {
  photo: { src: "/images/dock/dock-night-portrait.jpg", w: 1024, h: 1536 },
  bottles: [
    { x: 315, y: 860, w: 100, h: 150, cork: [298, 785] },
    { x: 528, y: 878, w: 100, h: 150, cork: [515, 808] },
    { x: 730, y: 865, w: 100, h: 150, cork: [722, 792] },
  ],
  bottlesFoot: 945,
  limicon: { x: 535, y: 520, w: 460, h: 190 },
  word: { x: 535, y: 462, size: 64, drawn: true },
  cave: [535, 590],
  moon: [512, 130, 78],
  moonPath: [532, 860, 40, 280],
  lit: [[0, 1175, 1024, 361, 0.65, "rect"]], // the dock
  dive: [
    { ix: 535, iy: 500, z: 2.6, sx: 0.5, sy: 0.5 },
    { ix: 535, iy: 590, z: 5.5, sx: 0.5, sy: 0.5 },
  ],
  home: { ix: 512, iy: 768, z: 1, sx: 0.5, sy: 0.5 },
};

/** Phones held upright, narrower than the tall photo's own 2:3, get the tall photo; tablets keep the wide one. */
export function dockView(w: number, h: number): DockView {
  return w / h < 0.68 ? TALL_VIEW : WIDE_VIEW;
}
