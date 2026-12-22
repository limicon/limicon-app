import { describe, expect, it } from "vitest";

import { doorLayout, DOORS, placeFor } from "./immersive";

describe("placeFor", () => {
  it("gives Members home no place: it's the doorways", () => {
    expect(placeFor("/members")).toBeNull();
    expect(placeFor("/members/")).toBeNull();
  });

  it("puts each page in its own place, and related pages together", () => {
    expect(placeFor("/members/updates/new")?.place).toBe("updates");
    expect(placeFor("/members/people/abc")?.place).toBe("profile");
    for (const tab of ["", "/map", "/matches"]) expect(placeFor(`/members/people${tab}`)?.place).toBe("people");
    expect(placeFor("/members/content")?.place).toBe("schedule");
    expect(placeFor("/members/accessibility")).toEqual(placeFor("/members/settings"));
    expect(placeFor("/members/feedback/host/abc")?.place).toBe("forms");
    expect(placeFor("/members/forms/volunteer")?.place).toBe("forms");
    expect(placeFor("/members/chats/abc")).toEqual({ place: "chats", src: "/images/members/place-chats.jpg", focus: 35 });
  });

  it("falls back to a quiet place for pages it doesn't know", () => {
    expect(placeFor("/members/something-new")?.place).toBe("settings");
  });
});

describe("doorLayout", () => {
  it("covers wide windows with the photo, keeping every doorway clear of the panel", () => {
    for (const [w, h] of [[1440, 900], [1920, 1080], [1024, 768], [900, 700], [1280, 720]] as const) {
      const { photo, doors } = doorLayout(w, h);
      expect(photo.left).toBeLessThanOrEqual(0);
      expect(photo.top).toBeLessThanOrEqual(0);
      expect(photo.left + photo.width).toBeGreaterThanOrEqual(w);
      expect(photo.top + photo.height).toBeGreaterThanOrEqual(h);
      const panelLeft = w - 16 - Math.min(760, w * 0.4);
      for (const door of DOORS) {
        const d = doors[door.key];
        expect(d.left - d.width / 2).toBeGreaterThan(0);
        expect(d.left + d.width / 2).toBeLessThan(panelLeft);
      }
    }
  });

  it("fills a phone or portrait tablet's width with every doorway in view and tappable, at the top", () => {
    for (const [w, h] of [[390, 844], [360, 640], [768, 1024], [1024, 1366]] as const) {
      const { photo, doors } = doorLayout(w, h);
      expect(photo.left + photo.width).toBeGreaterThanOrEqual(w);
      for (const door of DOORS) {
        const d = doors[door.key];
        expect(d.width).toBeGreaterThanOrEqual(44);
        expect(d.left - d.width / 2).toBeGreaterThanOrEqual(0);
        expect(d.left + d.width / 2).toBeLessThanOrEqual(w);
        expect(d.top + d.height / 2).toBeLessThan(photo.height);
      }
    }
  });
});
