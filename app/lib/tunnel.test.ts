import { describe, expect, it } from "vitest";

import { frameOf, onScreen } from "./dock";
import { lightAt, stepZoom, TALL_TUNNEL, TUNNEL_STEPS, tunnelCamera, tunnelView, WIDE_TUNNEL } from "./tunnel";

const lightOnScreen = (w: number, h: number, z: number) => {
  const view = tunnelView(w, h);
  return onScreen(frameOf(w, h, tunnelCamera(w, h, z), view), ...view.light);
};

describe("tunnel", () => {
  it("comes closer to the light with each step", () => {
    const zooms = TUNNEL_STEPS.map(stepZoom);
    for (let i = 1; i < zooms.length; i++) expect(zooms[i]!).toBeGreaterThan(zooms[i - 1]!);
  });

  it("uses the upright photo on upright screens", () => {
    expect(tunnelView(390, 844)).toBe(TALL_TUNNEL);
    expect(tunnelView(768, 1024)).toBe(TALL_TUNNEL);
    expect(tunnelView(1400, 800)).toBe(WIDE_TUNNEL);
  });

  it("puts the light right of center on wide screens, leaving room for the form", () => {
    for (const step of TUNNEL_STEPS) expect(lightOnScreen(1400, 800, stepZoom(step))[0]).toBeGreaterThan(700);
  });

  it("keeps the light on screen on phones and tablets", () => {
    for (const [w, h] of [[390, 844], [768, 1024]] as const) {
      for (const step of TUNNEL_STEPS) {
        const [x, y] = lightOnScreen(w, h, stepZoom(step));
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(w);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(h);
      }
    }
  });

  it("counts the steps", () => {
    expect(lightAt("email")).toBe(0);
    expect(lightAt("profile")).toBe(4);
  });
});
