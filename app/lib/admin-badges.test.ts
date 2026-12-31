import { describe, expect, test } from "vitest";

import { ADMIN_BADGES, badgePageAt, badgesFor, badgeWords, countsByItem, shownBadges, URGENT_PATH } from "./admin-badges";
import { ALL_PRIVILEGES } from "./admin-roles";

const everyone = new Set([...ALL_PRIVILEGES, "organizing"]);
const keys = (badges: Iterable<{ key: string }>) => [...badges].map((badge) => badge.key);

describe("badges", () => {
  test("what waits for someone is on to begin with, and what's only new is off", () => {
    expect([...shownBadges(everyone, new Map())]).toEqual(["urgent", "tasks", "discussions", "emails", "insights", "incidents", "co_creation", "stitchfest", "reports"]);
    expect(keys(ADMIN_BADGES.filter((badge) => !badge.on))).toEqual(["feedback", "content", "sessions", "users"]);
  });

  test("a choice replaces the default, only for badges the person's roles cover", () => {
    const shown = shownBadges(new Set(["orders"]), new Map([["tasks", false], ["users", true], ["reports", true]]));
    expect([...shown]).toEqual(["users"]);
    expect(shownBadges(everyone, new Map([["urgent", false]])).has("urgent")).toBe(true);
    expect(keys(badgesFor(new Set(["website"])))).toEqual(["tasks"]);
  });

  test("badges beside the same menu item add up", () => {
    expect(countsByItem({ stitchfest: 2, feedback: 3, host: 1, harvest: 2, content: 1, tasks: 4 })).toMatchObject({ "/admin/forms": 6, "/admin/tasks": 4, "/admin/users": 0 });
    expect(badgeWords("/admin/forms")).toBe("to look at");
    expect(badgeWords(URGENT_PATH)).toBe("to deal with");
  });

  test("only the page itself clears its badge, not one below it", () => {
    expect(badgePageAt("/admin/sessions")).toBe("sessions");
    expect(badgePageAt("/admin/forms/submissions/harvest/")).toBe("harvest");
    expect(badgePageAt("/admin/users/123")).toBeNull();
    expect(badgePageAt("/admin/forms")).toBeNull();
  });
});
