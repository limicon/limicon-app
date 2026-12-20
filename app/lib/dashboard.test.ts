import { describe, expect, it } from "vitest";

import { agoText, columns, DEFAULT_WIDGETS, hiddenWidgets, moveWidget, sinceText, startsText, widgetOrder } from "./dashboard";

describe("widgetOrder", () => {
  it("starts with every widget in the default order", () => {
    expect(widgetOrder(null)).toEqual([...DEFAULT_WIDGETS]);
  });

  it("keeps a saved order, dropping unknown and repeated widgets", () => {
    expect(widgetOrder(["posts", "gone", "upcoming", "posts"])).toEqual(["posts", "upcoming"]);
  });

  it("keeps an empty dashboard empty", () => {
    expect(widgetOrder([])).toEqual([]);
  });
});

describe("hiddenWidgets", () => {
  it("lists the widgets left out, A to Z", () => {
    expect(hiddenWidgets(["upcoming", "posts", "content"])).toEqual(["newSessions", "mentions", "joined"]);
  });
});

describe("moveWidget", () => {
  const order = ["upcoming", "newSessions", "content"] as const;

  it("moves a widget by places, and stops at the ends", () => {
    expect(moveWidget(order, "content", -2)).toEqual(["content", "upcoming", "newSessions"]);
    expect(moveWidget(order, "upcoming", 5)).toEqual(["newSessions", "content", "upcoming"]);
    expect(moveWidget(order, "upcoming", -1)).toEqual([...order]);
  });
});

describe("columns", () => {
  it("reads across: left, right, left, right", () => {
    expect(columns([1, 2, 3, 4, 5])).toEqual([[1, 3, 5], [2, 4]]);
  });
});

describe("times on the dashboard", () => {
  const zone = "America/Chicago";
  const now = new Date("2026-12-15T18:00:00Z"); // Tuesday noon in Chicago

  it("says how long ago, in the member's own days", () => {
    expect(agoText(new Date("2026-12-15T17:59:40Z"), now, zone)).toBe("Just now");
    expect(agoText(new Date("2026-12-15T17:50:00Z"), now, zone)).toBe("10 min ago");
    expect(agoText(new Date("2026-12-15T15:00:00Z"), now, zone)).toBe("3 hours ago");
    expect(agoText(new Date("2026-12-14T15:00:00Z"), now, zone)).toBe("Yesterday");
    expect(agoText(new Date("2026-12-12T15:00:00Z"), now, zone)).toBe("Saturday");
    expect(agoText(new Date("2026-12-01T15:00:00Z"), now, zone)).toBe("December 1");
  });

  it("says when a session starts", () => {
    expect(startsText(new Date("2026-12-15T21:00:00Z"), now, zone)).toBe("Today at 3:00 PM");
    expect(startsText(new Date("2026-12-16T15:30:00Z"), now, zone)).toBe("Tomorrow at 9:30 AM");
  });

  it("names the last visit like a person would", () => {
    expect(sinceText(null, now, zone)).toBe("New this past week");
    expect(sinceText(new Date("2026-12-15T14:00:00Z"), now, zone)).toBe("New since your last visit, this morning");
    expect(sinceText(new Date("2026-12-14T01:00:00Z"), now, zone)).toBe("New since your last visit, Sunday evening");
    expect(sinceText(new Date("2026-12-15T00:00:00Z"), now, zone)).toBe("New since your last visit, yesterday evening");
  });
});
