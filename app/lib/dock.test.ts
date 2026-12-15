import { describe, expect, it } from "vitest";

import { DOCK_PHOTO, frameOf, homeCamera, onScreen, signMode, signPlace } from "./dock";

describe("frameOf", () => {
  it("covers the screen with the photo, leaving no gap at an edge", () => {
    for (const [w, h] of [[1440, 860], [375, 812], [1134, 607], [2560, 1080]] as const) {
      const f = frameOf(w, h, homeCamera(signMode(w, h)));
      expect(f.x).toBeLessThanOrEqual(0);
      expect(f.y).toBeLessThanOrEqual(0);
      expect(f.x + DOCK_PHOTO.w * f.scale).toBeGreaterThanOrEqual(w - 0.001);
      expect(f.y + DOCK_PHOTO.h * f.scale).toBeGreaterThanOrEqual(h - 0.001);
    }
  });

  it("puts the camera's photo point at its place on screen when there's room", () => {
    const f = frameOf(1000, 1000, { ix: 1040, iy: 470, z: 2, sx: 0.5, sy: 0.5 });
    const [x, y] = onScreen(f, 1040, 470);
    expect(x).toBeCloseTo(500);
    expect(y).toBeCloseTo(500);
  });
});

describe("signMode", () => {
  it("writes on the photo's sign on a desktop screen", () => {
    expect(signMode(1440, 860)).toBe("photo");
  });

  it("uses a panel along the bottom on a phone held upright", () => {
    expect(signMode(375, 812)).toBe("tall");
  });

  it("uses a panel over the photo's sign on a short, wide screen", () => {
    expect(signMode(800, 600)).toBe("side");
  });
});

describe("signPlace", () => {
  it("keeps a side panel on screen", () => {
    const [w, h] = [800, 600];
    const place = signPlace(frameOf(w, h, homeCamera("side")), "side", w, h);
    expect(place.mode).toBe("side");
    if (place.mode !== "side") return;
    expect(place.left).toBeGreaterThanOrEqual(12);
    expect(place.left + place.width).toBeLessThanOrEqual(w - 12);
    expect(place.top).toBeGreaterThanOrEqual(64);
  });

  it("shows the bottles and LIMICON together on an upright tablet, and the bottles on a phone", () => {
    const seen = (w: number, h: number) => {
      const f = frameOf(w, h, homeCamera("tall", w, h));
      return [-f.x / f.scale, (w - f.x) / f.scale];
    };
    const [tabletLeft, tabletRight] = seen(768, 1024);
    expect(tabletLeft).toBeLessThanOrEqual(880);
    expect(tabletRight).toBeGreaterThanOrEqual(1535);
    const [phoneLeft, phoneRight] = seen(375, 812);
    expect(phoneLeft).toBeLessThanOrEqual(895);
    expect(phoneRight).toBeGreaterThanOrEqual(1177);
  });

  it("leaves room above a phone's panel for the bottles", () => {
    const [w, h] = [375, 812];
    const place = signPlace(frameOf(w, h, homeCamera("tall")), "tall", w, h);
    expect(place.mode).toBe("tall");
    if (place.mode !== "tall") return;
    expect(place.width).toBe(355);
    expect(h - place.bottom - place.maxHeight).toBeGreaterThanOrEqual(70);
  });
});
