import { describe, expect, test } from "vitest";

import { easedProgress } from "./eased-progress";

describe("eased progress", () => {
  test("starts empty, is most of the way at the usual time, and never passes the ceiling", () => {
    expect(easedProgress(0, 6000)).toBe(0);
    expect(easedProgress(6000, 6000)).toBeGreaterThan(70);
    expect(easedProgress(6000, 6000)).toBeLessThan(80);
    expect(easedProgress(600_000, 6000)).toBeLessThanOrEqual(90);
    expect(easedProgress(600_000, 6000, 95)).toBeGreaterThan(90);
  });

  test("always moves forward, slowing as it goes", () => {
    const steps = [1000, 2000, 3000, 4000].map((t) => easedProgress(t, 6000));
    const gains = steps.slice(1).map((s, i) => s - steps[i]!);
    expect(gains.every((g) => g > 0)).toBe(true);
    expect(gains[0]!).toBeGreaterThan(gains[2]!);
  });
});
