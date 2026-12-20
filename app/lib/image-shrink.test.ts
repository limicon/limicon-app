import { describe, expect, test } from "vitest";

import { renamedFor, shrinkPlan } from "./image-shrink";

describe("shrinkPlan", () => {
  test("scales a large photo so its longest side is 2048, keeping its shape", () => {
    expect(shrinkPlan("image/jpeg", 4032, 3024)).toEqual({ width: 2048, height: 1536, type: "image/jpeg" });
    expect(shrinkPlan("image/jpeg", 3024, 4032)).toEqual({ width: 1536, height: 2048, type: "image/jpeg" });
  });

  test("keeps a small picture's size, still redrawing it to compress it", () => {
    expect(shrinkPlan("image/jpeg", 800, 600)).toEqual({ width: 800, height: 600, type: "image/jpeg" });
  });

  test("turns PNG and WebP into WebP, which keeps see-through parts", () => {
    expect(shrinkPlan("image/png", 3000, 1000)).toEqual({ width: 2048, height: 683, type: "image/webp" });
    expect(shrinkPlan("image/webp", 100, 100)?.type).toBe("image/webp");
  });

  test("leaves GIFs, other types and empty pictures alone", () => {
    expect(shrinkPlan("image/gif", 4000, 4000)).toBeNull();
    expect(shrinkPlan("image/svg+xml", 4000, 4000)).toBeNull();
    expect(shrinkPlan("image/jpeg", 0, 10)).toBeNull();
  });
});

describe("renamedFor", () => {
  test("gives the name the new type's extension", () => {
    expect(renamedFor("IMG_0042.PNG", "image/webp")).toBe("IMG_0042.webp");
    expect(renamedFor("holiday.photo.jpeg", "image/jpeg")).toBe("holiday.photo.jpg");
    expect(renamedFor("", "image/jpeg")).toBe("picture.jpg");
  });
});
