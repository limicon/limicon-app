import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { getViewerZone } from "./viewer-zone.server";

/** A database whose profiles all have this time zone. */
const saved = (timeZone: string | null) => (async () => [{ timeZone }]) as unknown as Db;
const zone = (timeZone: string | null, cookie: string | null) => getViewerZone(saved(timeZone), "someone", cookie);

describe("the time zone a member's times show in", () => {
  test("is the one they picked, else their browser's, else Toronto's", async () => {
    const cookie = "theme=dark; tz=Asia%2FTokyo; other=1";
    expect(await zone("Europe/London", cookie)).toEqual({ zone: "Europe/London", source: "profile" });
    expect(await zone(null, cookie)).toEqual({ zone: "Asia/Tokyo", source: "browser" });
    expect(await zone(null, null)).toEqual({ zone: "America/Toronto", source: "fallback" });
  });

  test("passes over a saved zone or a cookie that isn't a time zone", async () => {
    expect(await zone("Mars/Olympus", "tz=Asia%2FTokyo")).toEqual({ zone: "Asia/Tokyo", source: "browser" });
    for (const cookie of ["tz=", "tz=Mars", "notz=Asia%2FTokyo", "tz=%", "tz=%E0%A4%A"]) {
      expect(await zone(null, cookie), cookie).toEqual({ zone: "America/Toronto", source: "fallback" });
    }
  });
});
