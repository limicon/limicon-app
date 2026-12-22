import { describe, expect, test } from "vitest";

import { EMOJI_GROUPS, searchEmojis } from "./emoji-data";
import { isEmoji, QUICK_REACTIONS, SKIN_TONES, whoReacted, withMine, withTone } from "./reactions";

describe("reactions", () => {
  test("takes exactly one emoji, and nothing else", () => {
    for (const { emoji } of QUICK_REACTIONS) expect(isEmoji(emoji)).toBe(true);
    for (const value of ["👩🏽‍🚀", "🏳️‍🌈", "🇧🇷", "👨‍👩‍👧‍👦"]) expect(isEmoji(value)).toBe(true);
    for (const value of ["", "a", "1", "👍👍", "👍 ", "<b>", "👍".repeat(20), null, undefined, 5]) expect(isEmoji(value)).toBe(false);
  });

  test("accepts every emoji the picker offers, in every skin tone, within the database's limit", () => {
    const all = EMOJI_GROUPS.flatMap((g) => g.emojis);
    expect(all.length).toBeGreaterThan(1800);
    const offered = all.flatMap((e) => (e.tones ? SKIN_TONES.map((t) => withTone(e.emoji, t.tone)) : [e.emoji]));
    expect(offered.filter((emoji) => !isEmoji(emoji))).toEqual([]);
    expect(Math.max(...offered.map((emoji) => [...emoji].length))).toBeLessThanOrEqual(16);
  });

  test("gives emojis a skin tone where they take one", () => {
    expect(withTone("👍", "🏽")).toBe("👍🏽");
    expect(withTone("✌️", "🏿")).toBe("✌🏿");
    expect(withTone("👩‍🚀", "🏻")).toBe("👩🏻‍🚀");
    expect(withTone("🎉", "🏽")).toBe("🎉");
    expect(withTone("👍", "")).toBe("👍");
  });

  test("finds emojis by name or keyword", () => {
    const found = (query: string) => searchEmojis(query).map((e) => e.emoji);
    expect(found("high five")).toContain("✋");
    expect(found("Rainbow flag")).toContain("🏳️‍🌈");
    expect(found("laugh")).toContain("😂");
    expect(found("  ")).toEqual([]);
  });

  test("names up to three people who reacted one way, and counts the rest", () => {
    const people = ["Ada", "Bo", "Cy", "Di", "Ed"].map((name, i) => ({ name, emoji: i === 1 ? "❤️" : "👍" }));
    expect(whoReacted(people, "❤️")).toEqual({ names: "Bo", more: 0 });
    expect(whoReacted(people, "👍")).toEqual({ names: "Ada, Cy, Di", more: 1 });
    expect(whoReacted(people, null)).toEqual({ names: "Ada, Bo, Cy", more: 2 });
    expect(whoReacted(people, "🎉")).toEqual({ names: "", more: 0 });
  });

  test("shows the viewer's choice before the server answers", () => {
    const before = { counts: [{ emoji: "👍", count: 2 }, { emoji: "❤️", count: 1 }], mine: "❤️" };
    expect(withMine(before, "❤️")).toEqual(before);
    expect(withMine(before, "👍")).toEqual({ counts: [{ emoji: "👍", count: 3 }], mine: "👍" });
    expect(withMine(before, null)).toEqual({ counts: [{ emoji: "👍", count: 2 }], mine: null });
    expect(withMine({ counts: [], mine: null }, "🌱")).toEqual({ counts: [{ emoji: "🌱", count: 1 }], mine: "🌱" });
  });
});
