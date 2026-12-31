/**
 * The underwater cave that registration swims through (components/tunnel-scene.tsx): each step
 * brings the light at its end closer, and connecting an email, after payment, looks up from the cave's exit
 * at the light on the water. Everything here is in a photo's own pixels unless it says screen.
 */
import type { Camera } from "~/lib/dock";

/** A photo, and where its light is in it. */
export type TunnelView = { src: string; w: number; h: number; light: readonly [number, number] };

/** The cave, swum toward its opening. Upright screens show its middle, around the light. */
export const CAVE_VIEW: TunnelView = { src: "/images/dock/cave.jpg", w: 1800, h: 1350, light: [985, 400] };
/** The cave's exit, looking up through the water at the light. */
export const EXIT_VIEW: TunnelView = { src: "/images/dock/cave-exit.jpg", w: 1200, h: 1800, light: [580, 380] };
export const KNOT = "/images/dock/knot.png";

/** The registration steps in the order they're swum, from asking whether they're new to connecting an email. */
export const TUNNEL_STEPS = ["start", "contact", "questions", "tickets", "payment", "connect"] as const;
export type TunnelStep = (typeof TUNNEL_STEPS)[number];

/** How close each step in the cave is to the light, as zoom past "just covers the screen". Connecting an email is at the exit. */
const STEP_ZOOM = [1.1, 1.22, 1.4, 1.6, 1.85] as const;
/** The light's brightness at the cave's last step. */
const BRIGHTEST = 3;

/** Where the dive lands, before the first step: the whole cave. */
export const ARRIVAL_ZOOM = 1;

/** Whether a step is at the cave's exit rather than in the cave. */
export const atExit = (step: TunnelStep) => step === "connect";

/** How close a step in the cave is to the light; the exit's step stays at the cave's last. */
export const stepZoom = (step: TunnelStep): number => STEP_ZOOM[Math.min(TUNNEL_STEPS.indexOf(step), STEP_ZOOM.length - 1)]!;

/** Wide screens keep room on the left for the step's form. */
const wide = (w: number) => w >= 900;

/**
 * The camera in the cave on a screen `w` wide at zoom `z`. On wide screens the light sits right of
 * center, leaving room for the form; on narrow ones it's centered, a little low.
 */
export function tunnelCamera(w: number, z: number): Camera {
  const [ix, iy] = CAVE_VIEW.light;
  return { ix, iy, z, sx: wide(w) ? 0.66 : 0.5, sy: wide(w) ? 0.5 : 0.6 };
}

/**
 * The camera at the cave's exit: `p` 0 looks at the floor below, and it rises to 1, looking up
 * at the light.
 */
export function exitCamera(w: number, p: number): Camera {
  return { ix: EXIT_VIEW.light[0], iy: 1300 + (720 - 1300) * p, z: 1 + 0.08 * p, sx: wide(w) ? 0.64 : 0.5, sy: 0.5 };
}

/** Through the light at the exit, at the end. */
export const SURFACE_CAMERA: Camera = { ix: EXIT_VIEW.light[0], iy: EXIT_VIEW.light[1], z: 3.6, sx: 0.5, sy: 0.45 };

/** Where registering ends: the Members home, which comes up through the light to "Welcome to Limicon". */
export const ARRIVED = "/members?arrived";

/** How bright the cave's light is at a step: 0 at the first, growing evenly to the cave's last. */
export const lightAt = (step: TunnelStep) => (Math.min(TUNNEL_STEPS.indexOf(step), STEP_ZOOM.length - 1) * BRIGHTEST) / (STEP_ZOOM.length - 1);
