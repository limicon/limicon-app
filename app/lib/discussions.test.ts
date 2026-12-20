import { expect, test } from "vitest";

import { DISCUSSION_IMAGE_KEY, discussionImageUrl, isNewTo, suggestTask } from "./discussions";

test("something is new when someone else wrote it after the viewer last looked", () => {
  const since = "2026-12-18T10:00:00Z";
  const item = (authorId: string | null, createdAt: string) => ({ authorId, createdAt });
  expect(isNewTo(item("bo", "2026-12-18T10:00:01Z"), "ada", since)).toBe(true);
  expect(isNewTo(item(null, "2026-12-18T10:00:01Z"), "ada", since)).toBe(true);
  expect(isNewTo(item("bo", since), "ada", since)).toBe(false);
  expect(isNewTo(item("ada", "2026-12-18T11:00:00Z"), "ada", since)).toBe(false);
});

test("pictures live in their own folder, served from the console", () => {
  const key = "discuss/3f2a0000-0000-4000-8000-000000000001.png";
  expect(DISCUSSION_IMAGE_KEY.test(key)).toBe(true);
  expect(DISCUSSION_IMAGE_KEY.test(key.replace("discuss/", "chat/"))).toBe(false);
  expect(discussionImageUrl(key)).toBe("/admin/discussions/pictures/3f2a0000-0000-4000-8000-000000000001.png");
});

test("a task's name is suggested from the words, without a reply's tag, cut at a word when long", () => {
  const bo = [{ id: "bo", name: "Bo Zq" }];
  expect(suggestTask("@Bo Zq, book the\n\nbig hall ", bo)).toBe("book the big hall");
  expect(suggestTask("Ask @Bo Zq about it", bo)).toBe("Ask @Bo Zq about it");
  expect(suggestTask("", [])).toBe("");
  const long = suggestTask("chairs and ".repeat(40), []);
  expect([...long].length).toBeLessThanOrEqual(200);
  expect(long).toMatch(/ (chairs|and)…$/);
});
