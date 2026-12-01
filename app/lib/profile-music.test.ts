import { describe, expect, test } from "vitest";

import { MUSIC_KEY, musicUrl, parseRange } from "./profile-music";

describe("parseRange", () => {
  test("reads the part of the file a browser asks for", () => {
    expect(parseRange("bytes=0-1", 100)).toEqual({ offset: 0, length: 2 });
    expect(parseRange("bytes=40-", 100)).toEqual({ offset: 40, length: 60 });
    expect(parseRange("bytes=90-500", 100)).toEqual({ offset: 90, length: 10 });
    expect(parseRange("bytes=-10", 100)).toEqual({ offset: 90, length: 10 });
    expect(parseRange("bytes=-500", 100)).toEqual({ offset: 0, length: 100 });
  });

  test("sends the whole file without a range it handles, and refuses one past the end", () => {
    for (const header of [null, "", "bytes=-", "bytes=5-2", "bytes=0-1,5-6", "items=0-1"]) {
      expect(parseRange(header, 100)).toBeNull();
    }
    expect(parseRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseRange("bytes=-0", 100)).toBe("unsatisfiable");
  });
});

test("songs have keys and addresses of their own", () => {
  const id = "3f2a1b4c-0000-4000-8000-000000000001";
  expect(MUSIC_KEY.test(`music/${id}.mp3`)).toBe(true);
  expect(MUSIC_KEY.test(`voice/${id}.mp3`)).toBe(false);
  expect(MUSIC_KEY.test(`music/${id}.html`)).toBe(false);
  expect(musicUrl(`music/${id}.mp3`)).toBe(`/members/music/${id}.mp3`);
});
