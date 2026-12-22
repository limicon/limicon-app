// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vitest";

import { searchEmojis } from "~/lib/emoji-data";
import { show } from "../test/dom";
import EmojiPicker from "./emoji-picker";

beforeEach(() => localStorage.clear());

test("a search finds emojis with every word typed, by name or by what they're about", () => {
  const found = (query: string) => searchEmojis(query).map((e) => e.emoji);
  expect(found("RED  heart")).toContain("❤️");
  expect(found("red heart")).not.toContain("💙");
  expect(found("thumbs up")).toContain("👍");
  expect(found("   ")).toEqual([]);
  expect(found("qqqq")).toEqual([]);
});

test("the picker searches, says when nothing matches, and leaves the search when a kind is chosen", async () => {
  const onPick = vi.fn();
  const { user, getByRole, getByText } = await show(<EmojiPicker onPick={onPick} />);
  const search = getByRole("searchbox", { name: "Search emojis" }) as HTMLInputElement;
  await user.type(search, "qqqq");
  getByText("No emojis match. Try another word.");
  await user.click(getByRole("button", { name: "Food & Drink" }));
  expect(search.value).toBe("");
  await user.click(getByRole("button", { name: "pizza" }));
  expect(onPick).toHaveBeenCalledWith("🍕");
});

test("the skin tone chosen is used where there is one, and remembered", async () => {
  const onPick = vi.fn();
  const first = await show(<EmojiPicker onPick={onPick} />);
  await first.user.click(first.getByRole("button", { name: "Dark" }));
  first.unmount();
  const { user, getByRole } = await show(<EmojiPicker onPick={onPick} />);
  await user.type(getByRole("searchbox"), "thumbs up");
  await user.click(getByRole("button", { name: "thumbs up" }));
  expect(onPick).toHaveBeenLastCalledWith("👍🏿");
});
