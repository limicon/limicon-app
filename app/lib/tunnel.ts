/**
 * The sea cave that registration swims through (components/tunnel-scene.tsx): each step brings the
 * daylight at its end closer, and the last goes out through it. The photo is taken from the water's
 * surface, so the swimmer's head stays above it. Only the dive from the dock goes under, for a moment,
 * before coming up in the cave. Everything here is in the photo's
 * own coordinates (its `w` and `h`) unless it says screen.
 */
import type { Camera } from "~/lib/dock";

/** A photo, the size its coordinates are measured in, and where its light is. The file can hold more pixels than that, to stay sharp up close. */
export type TunnelView = { src: string; w: number; h: number; light: readonly [number, number] };

/** The cave, swum toward its opening. The file is 2800 pixels wide, since the last steps zoom in past twice its size. Upright screens show its middle, around the light. */
export const CAVE_VIEW: TunnelView = { src: "/images/dock/sea-cave.webp", w: 1536, h: 1024, light: [787, 480] };
/** Under the water after the dive, looking up at the daylight. */
export const UNDER_VIEW: TunnelView = { src: "/images/dock/cave-exit.jpg", w: 1200, h: 1800, light: [595, 400] };
/** The water's color, which the dive ends in and the view from under it clears from. */
export const DIVE_WATER = "12,44,66";
/** Swimming on through the cave: one recording, as long as the swim to the next step. It's a quiet recording, so it's played louder than it was made. */
export const SWIM_SOUND = { src: "/images/dock/cave-swim.m4a", volume: 2 } as const;
export const SWIM_MS = 2300;

/** How far the view rises and falls with the strokes, partway (0 to 1) through a swim, in photo pixels. It starts and ends level. */
export const strokeBob = (p: number) => 7 * Math.sin(p * Math.PI) * Math.sin(p * Math.PI * 6);

export const KNOT = "/images/dock/knot.png";

/** The registration steps in the order they're swum, from asking whether they're new to connecting an email. */
export const TUNNEL_STEPS = ["start", "contact", "questions", "tickets", "payment", "connect"] as const;
export type TunnelStep = (typeof TUNNEL_STEPS)[number];

/** How close each step is to the light, as zoom past "just covers the screen". Any closer, the photo blurs and the water leaves the screen. */
const STEP_ZOOM = [1.1, 1.25, 1.45, 1.7, 2, 2.35] as const;
/** The light's brightness at the last step. */
const BRIGHTEST = 3;

/** Where the dive comes up, before the first step: nearly the whole cave. */
export const ARRIVAL_ZOOM = 1.06;

export const stepZoom = (step: TunnelStep): number => STEP_ZOOM[TUNNEL_STEPS.indexOf(step)]!;

/** Whether going from one step to another is swimming on, rather than going back. */
export const swimsOn = (from: TunnelStep, to: TunnelStep) => TUNNEL_STEPS.indexOf(to) > TUNNEL_STEPS.indexOf(from);

/** Wide screens keep room on the left for the step's form. */
const wide = (w: number) => w >= 900;

/**
 * The camera in the cave on a screen `w` wide at zoom `z`, `bob` photo pixels above or below level.
 * On wide screens the light sits right of center, leaving room for the form; on narrow ones it's
 * centered. It's never below the middle, so the water stays in view under it.
 */
export function tunnelCamera(w: number, z: number, bob = 0): Camera {
  const [ix, iy] = CAVE_VIEW.light;
  return { ix, iy: iy + bob, z, sx: wide(w) ? 0.66 : 0.5, sy: wide(w) ? 0.42 : 0.5 };
}

/** The camera under the water on a screen `w` wide: `p` 0 looks at the rock below, and it rises to 1, at the light, which lies where the cave's opening will be. */
export function underCamera(w: number, p: number): Camera {
  const [ix, iy] = UNDER_VIEW.light;
  return { ix, iy: 1050 + (iy - 1050) * p, z: 1 + 0.9 * p, sx: 0.5 + (wide(w) ? 0.16 : 0) * p, sy: 0.5 };
}

/** How far the view dips and lifts, in photo pixels, as it settles (0 to 1) after coming up. It starts low in the water and ends level. */
export const surfaceBob = (p: number) => 22 * (1 - p) ** 2 * Math.cos(p * Math.PI * 3);

/** Out through the cave's opening, at the end. */
export const OUTSIDE_CAMERA: Camera = { ix: CAVE_VIEW.light[0], iy: CAVE_VIEW.light[1], z: 7, sx: 0.5, sy: 0.5 };

/** Where registering ends: the Members home, which comes up through the light to "Welcome to Limicon". */
export const ARRIVED = "/members?arrived";

/** How bright the cave's light is at a step: 0 at the first, growing evenly to the last. */
export const lightAt = (step: TunnelStep) => (TUNNEL_STEPS.indexOf(step) * BRIGHTEST) / (TUNNEL_STEPS.length - 1);
