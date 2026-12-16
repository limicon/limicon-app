import { describe, expect, it } from "vitest";

import { isDaylight, isExperience, shownExperience, topExperience } from "./experience";

// Chicago: UTC-6 in winter, UTC-5 in summer (getTimezoneOffset gives minutes west of UTC).
const chicagoWinter = { jan: 360, jul: 300, now: 360 };
const chicagoSummer = { jan: 360, jul: 300, now: 300 };
// Sydney: daylight saving in January.
const sydneyJanuary = { jan: -660, jul: -600, now: -660 };

describe("isDaylight", () => {
  it("knows a winter noon from a winter evening", () => {
    expect(isDaylight(12, 349, chicagoWinter)).toBe(true);
    expect(isDaylight(18, 349, chicagoWinter)).toBe(false);
    expect(isDaylight(6, 349, chicagoWinter)).toBe(false);
  });

  it("keeps summer evenings light under daylight saving", () => {
    expect(isDaylight(20, 180, chicagoSummer)).toBe(true);
    expect(isDaylight(22, 180, chicagoSummer)).toBe(false);
  });

  it("treats the southern hemisphere's January as summer", () => {
    expect(isDaylight(20, 15, sydneyJanuary)).toBe(true);
    expect(isDaylight(23, 15, sydneyJanuary)).toBe(false);
  });
});

describe("isExperience", () => {
  it("accepts the three experiences and nothing else", () => {
    expect(["simple", "dreamy", "immersive"].every(isExperience)).toBe(true);
    expect(isExperience("fancy")).toBe(false);
    expect(isExperience(null)).toBe(false);
  });
});

describe("shownExperience", () => {
  it("offers Immersive on computers and stops at Dreamy on phones", () => {
    expect(topExperience(false)).toBe(2);
    expect(topExperience(true)).toBe(1);
  });

  it("shows a remembered Immersive as Dreamy on a phone, and as Immersive elsewhere", () => {
    expect(shownExperience("immersive", true)).toBe(1);
    expect(shownExperience("immersive", false)).toBe(2);
    expect(shownExperience("simple", true)).toBe(0);
    expect(shownExperience(null, true)).toBe(0);
  });
});
