import { describe, expect, test } from "vitest";

import { changedMatches, distanceLabel, freshenSaved, isWorthSaving, matchingText, milesBetween, orderMatches, pickMatches, similarityPercent, textHash, type MyMatch } from "./member-matching";
import type { MatchCandidate } from "./profiles.server";

const candidate = (overrides: Partial<MatchCandidate> = {}): MatchCandidate => ({
  id: "a", name: "Ada Lovelace", avatarKey: null, isAdmin: false, headline: null, bio: null, location: null, businessName: null,
  titles: [], skills: [], interests: [], projects: [], allowMessages: true, ...overrides,
});

const match = (id: string, percent: number, miles: number | null): MyMatch => ({
  id, name: id, avatarKey: null, isAdmin: false, headline: null, location: null, percent, miles, reason: null, allowMessages: true,
});

describe("My matches", () => {
  test("a profile's text leaves out the name and location, and is empty when there's nothing to match on", () => {
    expect(matchingText(candidate({ location: "London" }))).toBe("");
    const text = matchingText(candidate({ headline: "Weaving numbers", skills: ["Maths"], projects: [{ keywords: "Looms", description: "" }], location: "London" }));
    expect(text).toBe("Weaving numbers\nSkills: Maths\nProject: Looms");
    expect(text).not.toContain("Ada");
  });

  test("hashes text the same way every time", async () => {
    expect(await textHash("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  test("turns similarity into a percent held to 0–100", () => {
    expect([similarityPercent(0.734), similarityPercent(-0.2), similarityPercent(1.3)]).toEqual([73, 0, 100]);
  });

  test("measures miles between places, or nothing when one is unplaced", () => {
    const nyc = { latitude: 40.7128, longitude: -74.006 };
    const la = { latitude: 34.0522, longitude: -118.2437 };
    expect(milesBetween(nyc, la)).toBeGreaterThan(2440);
    expect(milesBetween(nyc, la)).toBeLessThan(2460);
    expect(milesBetween(nyc, { latitude: null, longitude: null })).toBeNull();
    expect([distanceLabel(null), distanceLabel(0), distanceLabel(1), distanceLabel(1234)]).toEqual([null, "Nearby", "1 mile away", "1,234 miles away"]);
  });

  test("picks the most and least alike, never the same person twice", () => {
    const scored = [0.9, 0.1, 0.5, 0.7, 0.3, 0.2, 0.8].map((similarity, i) => ({ id: `m${i}`, similarity }));
    const { most, least } = pickMatches(scored, 3);
    expect(most.map((m) => m.similarity)).toEqual([0.9, 0.8, 0.7]);
    expect(least.map((m) => m.similarity)).toEqual([0.1, 0.2, 0.3]);
    const few = pickMatches(scored.slice(0, 4), 3);
    expect(few.most.map((m) => m.similarity)).toEqual([0.9, 0.7, 0.5]);
    expect(few.least.map((m) => m.similarity)).toEqual([0.1]);
  });

  test("orders by match, or by distance with unknown distances last", () => {
    const list = [match("a", 60, null), match("b", 80, 500), match("c", 70, 20), match("d", 90, null)];
    expect(orderMatches(list, "match").map((m) => m.id)).toEqual(["d", "b", "c", "a"]);
    expect(orderMatches(list, "match", true).map((m) => m.id)).toEqual(["a", "c", "b", "d"]);
    expect(orderMatches(list, "distance").map((m) => m.id)).toEqual(["c", "b", "d", "a"]);
  });

  test("a saved result drops members who are gone and shows the rest as they are now", () => {
    const saved = { status: "ok" as const, placed: true, most: [match("a", 90, 5), match("b", 80, null)], least: [match("c", 10, null)] };
    const now = freshenSaved(saved, [candidate({ id: "a", name: "Ada King", headline: "Countess" }), candidate({ id: "c", name: "Cy" })]);
    expect(now.most).toEqual([{ ...match("a", 90, 5), name: "Ada King", headline: "Countess" }]);
    expect(now.least.map((m) => m.name)).toEqual(["Cy"]);
    expect(now.placed).toBe(true);
  });

  test("saves a run only when every sentence was written, or none was asked for", () => {
    const written = { ...match("a", 90, null), reason: "You both weave." };
    const result = (m: MyMatch[]) => ({ status: "ok" as const, placed: false, most: m, least: [] });
    expect(isWorthSaving(result([written]), true)).toBe(true);
    expect(isWorthSaving(result([written, match("b", 80, null)]), true)).toBe(false);
    expect(isWorthSaving(result([match("b", 80, null)]), false)).toBe(true);
  });
});

describe("changes to the matches last seen", () => {
  const people = (...ids: string[]) => ids.map((id) => ({ id }));
  const changes = (most: string[], least: string[]) =>
    changedMatches({ most: people("a", "b"), least: people("y", "z") }, { most: people(...most), least: people(...least) }, (id) => id.toUpperCase());

  test("the same people in another order is no change", () => {
    expect(changes(["b", "a"], ["z", "y"])).toEqual({ status: "same" });
  });

  test("names who is new in each list, and notices someone who left", () => {
    expect(changes(["a", "c"], ["y", "z"])).toEqual({ status: "changed", top: true, bottom: false, topNew: ["C"], bottomNew: [] });
    expect(changes(["a", "b"], ["y"])).toEqual({ status: "changed", top: false, bottom: true, topNew: [], bottomNew: [] });
  });
});
