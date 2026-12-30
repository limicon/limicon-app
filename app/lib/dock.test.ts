import { describe, expect, it } from "vitest";

import {
  between,
  CAVE,
  diveFrame,
  DOCK_PHOTO,
  frameBetween,
  frameOf,
  homeFrame,
  lakeScene,
  onScreen,
  SIGN_CUT,
  signFontRange,
  signHeight,
  signMode,
  signPlace,
  tintPixels,
} from "./dock";

const SCREENS = [[1440, 860], [1920, 1080], [1280, 800], [1134, 607], [2560, 1080], [375, 812], [430, 932], [768, 1024]] as const;
const frameAt = (w: number, h: number) => homeFrame(signMode(w, h), w, h);
const wide = SCREENS.filter(([w, h]) => signMode(w, h) === "photo");
const upright = [...SCREENS, [360, 640], [390, 664], [1100, 1000]].filter(([w, h]) => signMode(w!, h!) === "tall") as [number, number][];

it("lays each lake's video squarely over its photo, covering it from top to foot", () => {
  for (const mode of ["photo", "tall"] as const) {
    const { photo, video } = lakeScene(mode);
    expect(Math.abs(video!.x + video!.w / 2 - photo.w / 2)).toBeLessThan(2);
    expect(video!.y).toBeLessThanOrEqual(0);
    expect(video!.y + video!.h).toBeGreaterThanOrEqual(photo.h);
  }
});

describe("frameOf", () => {
  it("covers the screen with the photo, leaving no gap at an edge", () => {
    for (const [w, h] of wide) {
      const f = frameAt(w, h);
      expect(f.x).toBeLessThanOrEqual(0.001);
      expect(f.y).toBeLessThanOrEqual(0.001);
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
  it("lays the words on the photo's sign on wide screens, and shows the upright photo on upright ones", () => {
    expect(signMode(1440, 860)).toBe("photo");
    expect(signMode(1134, 607)).toBe("photo");
    expect(signMode(375, 812)).toBe("tall");
    expect(signMode(768, 1024)).toBe("tall");
  });
});

describe("homeFrame", () => {
  it("keeps the whole sign and the cave in view on wide screens", () => {
    for (const [w, h] of wide) {
      const f = frameAt(w, h);
      const [left, top] = onScreen(f, SIGN_CUT[0], SIGN_CUT[1]);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      const [caveX] = onScreen(f, ...CAVE);
      expect(caveX).toBeLessThan(w);
    }
  });

  it("fills an upright screen's width and foot, with the sign, the cave and the bottles in view and room for the buttons", () => {
    for (const [w, h] of upright) {
      const f = frameAt(w, h);
      const { photo, sign, cave, bottles } = lakeScene("tall");
      expect(f.x).toBeLessThanOrEqual(0.001);
      expect(f.x + photo.w * f.scale).toBeGreaterThanOrEqual(w - 0.001);
      expect(f.y + photo.h * f.scale).toBeGreaterThanOrEqual(h - 0.001);
      const [left] = onScreen(f, sign.cut[0], 0);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + sign.cut[2] * f.scale).toBeLessThanOrEqual(w);
      expect(onScreen(f, ...cave)[0]).toBeLessThan(w);
      expect(onScreen(f, ...cave)[1]).toBeGreaterThan(0);
      const place = signPlace(f, "tall", h);
      expect(place.top + signHeight(place, 0)).toBeLessThan(h - 80);
      for (const b of bottles) {
        const [x, y] = onScreen(f, b.hit.x, b.hit.y);
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(w);
        expect(y + (b.hit.h / 2) * f.scale).toBeLessThan(place.top - 30);
      }
      const [, caveY, , caveHalf] = lakeScene("tall").caveOpen;
      expect(onScreen(f, 0, caveY + caveHalf)[1]).toBeLessThan(place.top - 30);
    }
  });
});

describe("diving", () => {
  it("goes from the resting lake to the cave, then through its opening, without jumping at either end", () => {
    for (const [w, h] of [[1440, 860], [1180, 760], [375, 812], [820, 1180]] as const) {
      const scene = lakeScene(signMode(w, h));
      const [rest, near, through] = [frameAt(w, h), diveFrame(scene, w, h, "near"), diveFrame(scene, w, h, "through")];
      for (const [p, end] of [[0, rest], [1, near]] as const) {
        const f = frameBetween(rest, near, w, h, p);
        for (const key of ["scale", "x", "y"] as const) expect(f[key]).toBeCloseTo(end[key]);
      }
      expect(near.scale).toBeGreaterThan(rest.scale);
      expect(through.scale).toBeGreaterThan(near.scale);
      expect(onScreen(through, ...scene.cave)[0]).toBeCloseTo(w / 2);
      // The dock's sign is gone from view.
      const [left, top, width] = scene.sign.cut;
      const [right, signTop] = onScreen(through, left + width, top);
      expect(right < 0 || signTop > h).toBe(true);
    }
  });

  it("never shows past the photo's sides or foot on the way", () => {
    for (const [w, h] of [[1440, 860], [2560, 1080], [1180, 760], [375, 812], [820, 1180]] as const) {
      const scene = lakeScene(signMode(w, h));
      const [rest, near] = [frameAt(w, h), diveFrame(scene, w, h, "near")];
      for (let p = 0; p <= 1; p += 0.1) {
        const f = frameBetween(rest, near, w, h, p);
        expect(f.x).toBeLessThan(0.01);
        expect(f.x + scene.photo.w * f.scale).toBeGreaterThan(w - 0.01);
        expect(f.y + scene.photo.h * f.scale).toBeGreaterThan(h - 0.01);
      }
    }
  });
});

describe("signPlace", () => {
  it("sits exactly on the photo's sign, growing only downward", () => {
    const [w, h] = [1440, 860];
    const f = frameAt(w, h);
    const place = signPlace(f, "photo", h);
    const [left, top] = onScreen(f, SIGN_CUT[0], SIGN_CUT[1]);
    expect(place.left).toBeCloseTo(left);
    expect(place.top).toBeCloseTo(top);
    expect(place.width).toBeCloseTo(SIGN_CUT[2] * f.scale);
    expect(signHeight(place, 0)).toBeCloseTo(SIGN_CUT[3] * f.scale);
    expect(signHeight(place, 1e6)).toBeLessThanOrEqual(SIGN_CUT[3] * f.scale * 1.45 + 0.001);
    expect(place.top + signHeight(place, 1e6)).toBeLessThanOrEqual(h - 80);
  });

  it("keeps its top on the upright photo's sign, growing down over the dock with room for the buttons", () => {
    const [w, h] = [375, 812];
    const f = frameAt(w, h);
    const place = signPlace(f, "tall", h);
    expect(place.top).toBeCloseTo(onScreen(f, 0, lakeScene("tall").sign.cut[1])[1]);
    const tallest = signHeight(place, 1e6);
    expect(tallest).toBeGreaterThan(signHeight(place, 0));
    expect(place.top + tallest).toBeLessThan(h - 80);
  });

  it("keeps the words a comfortable size", () => {
    for (const [w, h] of SCREENS) {
      const { min, max } = signFontRange(signPlace(frameAt(w, h), signMode(w, h), h));
      expect(min).toBe(11.5);
      expect(max).toBeGreaterThanOrEqual(min);
      expect(max).toBeLessThanOrEqual(15.5);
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

describe("tintPixels", () => {
  it("dims by the brightness and leaves alpha alone", () => {
    const px = new Uint8ClampedArray([200, 100, 50, 128]);
    tintPixels(px, 0.5, 1);
    expect([...px]).toEqual([100, 50, 25, 128]);
  });

  it("turns grey at no saturation", () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255]);
    tintPixels(px, 1, 0);
    expect(px[0]).toBe(px[1]);
    expect(px[1]).toBe(px[2]);
  });
});
