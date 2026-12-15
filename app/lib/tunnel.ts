/**
 * The underwater tunnel that registration swims through (components/tunnel-scene.tsx): each step
 * brings the light at its end closer. Everything here is in the photo's own pixels
 * (public/images/dock/tunnel.jpg) unless it says screen.
 */
import type { Camera } from "~/lib/dock";

/** The tunnel's photo for a screen's shape, and where the light at its end is in it. */
export type TunnelView = { src: string; w: number; h: number; light: readonly [number, number] };

export const WIDE_TUNNEL: TunnelView = { src: "/images/dock/tunnel.jpg", w: 1672, h: 941, light: [1108, 498] };
/** For phones and tablets held upright: the light is centered. */
export const TALL_TUNNEL: TunnelView = { src: "/images/dock/tunnel-portrait.jpg", w: 1024, h: 1536, light: [512, 720] };

/** The upright photo for screens taller than they are wide. */
export const tunnelView = (w: number, h: number) => (w < h ? TALL_TUNNEL : WIDE_TUNNEL);
export const KNOT = "/images/dock/knot.png";

/** The registration steps in the order they're swum, from the email to the profile. */
export const TUNNEL_STEPS = ["email", "contact", "questions", "payment", "profile"] as const;
export type TunnelStep = (typeof TUNNEL_STEPS)[number];

/** How close each step is to the light, as zoom past "just covers the screen". */
const STEP_ZOOM = [1.15, 1.5, 2, 2.7, 3.7] as const;

/** Where the dive lands, before the first step: the whole tunnel. */
export const ARRIVAL_ZOOM = 1;
/** Through the light, at the end. */
export const SURFACE_ZOOM = 9;

/** How close a step is to the light. */
export const stepZoom = (step: TunnelStep): number => STEP_ZOOM[TUNNEL_STEPS.indexOf(step)]!;

/**
 * The camera on a screen `w` by `h` at zoom `z`. On wide screens the light sits right of center,
 * leaving room on the left for the step's form; on narrow ones it's centered, a little low.
 */
export function tunnelCamera(w: number, h: number, z: number): Camera {
  const [ix, iy] = tunnelView(w, h).light;
  const wide = w >= 900;
  return { ix, iy, z, sx: wide ? 0.68 : 0.5, sy: wide ? 0.5 : 0.6 };
}

/** Where registering ends: the Members home, which comes up through the light to "Welcome to Limicon". */
export const ARRIVED = "/members?arrived";

/** How bright the light is at a step: 0 at the first, growing by one with each step. */
export const lightAt = (step: TunnelStep) => TUNNEL_STEPS.indexOf(step);
