import { describe, expect, it } from "vitest";

import { between, DOCK_PHOTO, dockView, frameOf, homeCamera, onScreen, signMode, signPlace, TALL_VIEW, WIDE_VIEW } from "./dock";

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

describe("dockView", () => {
  it("gives phones held upright the tall photo, and tablets and wide screens the wide one", () => {
    expect(dockView(375, 812)).toBe(TALL_VIEW);
    expect(dockView(430, 932)).toBe(TALL_VIEW);
    expect(dockView(768, 1024)).toBe(WIDE_VIEW);
    expect(dockView(1440, 860)).toBe(WIDE_VIEW);
    expect(dockView(812, 375)).toBe(WIDE_VIEW);
  });

  it("keeps the tall photo's bottles and LIMICON on a phone, with the sign panel below the bottles", () => {
    for (const [w, h] of [[375, 812], [430, 932], [360, 640]] as const) {
      const f = frameOf(w, h, TALL_VIEW.home!, TALL_VIEW.photo);
      for (const b of TALL_VIEW.bottles) {
        const [x] = onScreen(f, b.x, b.y);
        expect(x - (b.w / 2) * f.scale).toBeGreaterThanOrEqual(0);
        expect(x + (b.w / 2) * f.scale).toBeLessThanOrEqual(w);
      }
      const [wordX] = onScreen(f, TALL_VIEW.word.x, TALL_VIEW.word.y);
      expect(wordX).toBeGreaterThan(w * 0.3);
      expect(wordX).toBeLessThan(w * 0.7);
      const foot = onScreen(f, 0, TALL_VIEW.bottlesFoot)[1];
      const place = signPlace(f, "tall", w, h, foot);
      if (place.mode !== "tall") throw new Error("expected a tall panel");
      if (h >= 700) expect(h - place.bottom - place.maxHeight).toBeGreaterThanOrEqual(foot);
    }
  });
});

describe("between", () => {
  it("runs from the first camera to the second", () => {
    const a = { ix: 0, iy: 0, z: 1, sx: 0.5, sy: 0.5 };
    const b = { ix: 100, iy: 50, z: 3, sx: 0.5, sy: 0.7 };
    expect(between(a, b, 0)).toEqual(a);
    expect(between(a, b, 1)).toEqual(b);
    expect(between(a, b, 0.5)).toEqual({ ix: 50, iy: 25, z: 2, sx: 0.5, sy: 0.6 });
  });
});
