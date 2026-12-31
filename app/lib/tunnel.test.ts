import { describe, expect, it } from "vitest";

import { between, frameOf, onScreen } from "./dock";
import { atExit, CAVE_VIEW, exitCamera, EXIT_VIEW, lightAt, stepZoom, SURFACE_CAMERA, TUNNEL_STEPS, tunnelCamera } from "./tunnel";

const caveSteps = TUNNEL_STEPS.filter((s) => !atExit(s));
const lightOnScreen = (w: number, h: number, z: number) => onScreen(frameOf(w, h, tunnelCamera(w, z), CAVE_VIEW), ...CAVE_VIEW.light);
const onScreenAt = (w: number, h: number, [x, y]: readonly [number, number]) => x > 0 && x < w && y > 0 && y < h;

describe("tunnel", () => {
  it("comes closer to the light with each step in the cave", () => {
    const zooms = caveSteps.map(stepZoom);
    for (let i = 1; i < zooms.length; i++) expect(zooms[i]!).toBeGreaterThan(zooms[i - 1]!);
  });

  it("puts only connecting an email at the cave's exit", () => {
    expect(TUNNEL_STEPS.filter(atExit)).toEqual(["connect"]);
  });

  it("puts the light right of center on wide screens, leaving room for the form", () => {
    for (const step of caveSteps) expect(lightOnScreen(1400, 800, stepZoom(step))[0]).toBeGreaterThan(700);
  });

  it("keeps the cave's light on screen on phones and tablets", () => {
    for (const [w, h] of [[390, 844], [768, 1024]] as const) {
      for (const step of caveSteps) expect(onScreenAt(w, h, lightOnScreen(w, h, stepZoom(step)))).toBe(true);
    }
  });

  it("rises at the exit toward the light, then goes through it", () => {
    for (const [w, h] of [[1400, 800], [390, 844], [768, 1024]] as const) {
      const at = (p: number, surf = 0) => onScreen(frameOf(w, h, between(exitCamera(w, p), SURFACE_CAMERA, surf), EXIT_VIEW), ...EXIT_VIEW.light);
      expect(onScreenAt(w, h, at(1, 1))).toBe(true);
      expect(at(1)[1]).toBeGreaterThan(at(0)[1]);
    }
  });

  it("brightens with each step", () => {
    const lights = caveSteps.map(lightAt);
    expect(lights[0]).toBe(0);
    for (let i = 1; i < lights.length; i++) expect(lights[i]!).toBeGreaterThan(lights[i - 1]!);
    expect(lightAt("connect")).toBe(lightAt("payment"));
  });
});
