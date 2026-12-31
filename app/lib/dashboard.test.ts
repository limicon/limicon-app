import { describe, expect, it } from "vitest";

import { agoText, DEFAULT_WIDGETS, happeningNow, hiddenWidgets, moveWidget, namesText, onNowText, sinceText, startsText, widgetOrder } from "./dashboard";

describe("widgetOrder", () => {
  it("starts with every box in the default order", () => {
    expect(widgetOrder(null)).toEqual([...DEFAULT_WIDGETS]);
  });

  it("keeps a saved order, dropping unknown and repeated boxes", () => {
    expect(widgetOrder(["shape", "gone", "now", "shape"])).toEqual(["shape", "now"]);
  });

  it("shows every box to a member whose saved ones are all gone", () => {
    expect(widgetOrder(["posts", "upcoming"])).toEqual([...DEFAULT_WIDGETS]);
  });

  it("keeps an empty dashboard empty", () => {
    expect(widgetOrder([])).toEqual([]);
  });
});

describe("hiddenWidgets", () => {
  it("lists the boxes left out, A to Z", () => {
    expect(hiddenWidgets(["now", "since"])).toEqual(["shape", "harvest", "stitchfest"]);
  });
});

describe("moveWidget", () => {
  const order = ["since", "now", "shape"] as const;

  it("moves a box by places, and stops at the ends", () => {
    expect(moveWidget(order, "shape", -2)).toEqual(["shape", "since", "now"]);
    expect(moveWidget(order, "since", 5)).toEqual(["now", "shape", "since"]);
    expect(moveWidget(order, "since", -1)).toEqual([...order]);
  });
});

describe("what's happening right now", () => {
  const at = (minutes: number) => new Date(Date.parse("2027-03-20T18:00:00Z") + minutes * 60_000);
  const now = at(0).getTime();
  const session = (id: string, from: number, to: number) => ({ id, startsAt: at(from), endsAt: at(to) });
  const ids = (sessions: { id: string }[]) => sessions.map((s) => s.id);

  it("lists what's under way or starts within the hour", () => {
    expect(ids(happeningNow([session("over", -90, 0), session("on", -30, 30), session("soon", 60, 120), session("later", 61, 120)], now))).toEqual(["on", "soon"]);
  });

  it("lists nothing when the next session is further off", () => {
    expect(happeningNow([session("over", -90, -1), session("later", 61, 120)], now)).toEqual([]);
  });

  it("says until when, or when it starts", () => {
    expect(onNowText(session("on", -30, 30), now, "UTC")).toBe("On now, until 6:30 PM");
    expect(onNowText(session("soon", 10, 60), now, "UTC")).toBe("Starts at 6:10 PM");
  });
});

it("names a few people and counts the rest", () => {
  expect(namesText(["Ada"], 1)).toBe("Ada");
  expect(namesText(["Ada", "Grace"], 2)).toBe("Ada and Grace");
  expect(namesText(["Ada", "Grace"], 5)).toBe("Ada, Grace and 3 more");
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
