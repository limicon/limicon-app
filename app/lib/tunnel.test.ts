import { describe, expect, it } from "vitest";

import { between, frameOf, onScreen } from "./dock";
import { CAVE_VIEW, lightAt, OUTSIDE_CAMERA, stepZoom, TUNNEL_STEPS, tunnelCamera, swimsOn, strokeBob, surfaceBob, UNDER_VIEW, underCamera } from "./tunnel";

const lightOnScreen = (w: number, h: number, z: number) => onScreen(frameOf(w, h, tunnelCamera(w, z), CAVE_VIEW), ...CAVE_VIEW.light);
const onScreenAt = (w: number, h: number, [x, y]: readonly [number, number]) => x > 0 && x < w && y > 0 && y < h;

describe("tunnel", () => {
  it("comes closer to the light with each step in the cave", () => {
    const zooms = TUNNEL_STEPS.map(stepZoom);
    for (let i = 1; i < zooms.length; i++) expect(zooms[i]!).toBeGreaterThan(zooms[i - 1]!);
  });

  it("swims on to a later step, and not back to an earlier one", () => {
    expect(swimsOn("contact", "questions")).toBe(true);
    expect(swimsOn("payment", "connect")).toBe(true);
    expect(swimsOn("questions", "contact")).toBe(false);
    expect(swimsOn("contact", "contact")).toBe(false);
  });

  it("rises and falls with the strokes, starting and ending level", () => {
    expect(strokeBob(0)).toBeCloseTo(0);
    expect(strokeBob(1)).toBeCloseTo(0);
    const bobs = Array.from({ length: 21 }, (_, i) => strokeBob(i / 20));
    expect(Math.max(...bobs)).toBeGreaterThan(3);
    expect(Math.min(...bobs)).toBeLessThan(-3);
  });

  it("comes up from the dive toward a light that stays on screen, and settles level", () => {
    for (const [w, h] of [[1400, 800], [390, 844], [768, 1024]] as const) {
      const at = (p: number) => onScreen(frameOf(w, h, underCamera(w, p), UNDER_VIEW), ...UNDER_VIEW.light);
      expect(at(1)[1]).toBeGreaterThan(at(0)[1]);
      expect(onScreenAt(w, h, at(1))).toBe(true);
    }
    expect(surfaceBob(0)).toBeGreaterThan(0);
    expect(surfaceBob(1)).toBeCloseTo(0);
  });

  it("keeps the water in view at every step", () => {
    const waterline = 665;
    for (const [w, h] of [[1400, 800], [390, 844], [768, 1024]] as const) {
      for (const step of TUNNEL_STEPS) expect(onScreen(frameOf(w, h, tunnelCamera(w, stepZoom(step)), CAVE_VIEW), 0, waterline)[1]).toBeLessThan(h * 0.95);
    }
  });

  it("puts the light right of center on wide screens, leaving room for the form", () => {
    for (const step of TUNNEL_STEPS) expect(lightOnScreen(1400, 800, stepZoom(step))[0]).toBeGreaterThan(700);
  });

  it("keeps the cave's light on screen on phones and tablets", () => {
    for (const [w, h] of [[390, 844], [768, 1024]] as const) {
      for (const step of TUNNEL_STEPS) expect(onScreenAt(w, h, lightOnScreen(w, h, stepZoom(step)))).toBe(true);
    }
  });

  it("goes out through the light at the end, keeping it on screen all the way", () => {
    for (const [w, h] of [[1400, 800], [390, 844], [768, 1024]] as const) {
      for (const out of [0, 0.25, 0.5, 0.75, 1]) {
        const camera = between(tunnelCamera(w, stepZoom("connect")), OUTSIDE_CAMERA, out);
        expect(onScreenAt(w, h, onScreen(frameOf(w, h, camera, CAVE_VIEW), ...CAVE_VIEW.light))).toBe(true);
      }
    }
  });

  it("brightens with each step", () => {
    const lights = TUNNEL_STEPS.map(lightAt);
    expect(lights[0]).toBe(0);
    for (let i = 1; i < lights.length; i++) expect(lights[i]!).toBeGreaterThan(lights[i - 1]!);
  });
});
