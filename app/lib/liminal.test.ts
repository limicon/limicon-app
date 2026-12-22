import { describe, expect, test } from "vitest";

import { BLANK_SESSION, checkSessionForm } from "./session-form";
import { mergeLiminalEdit, newLiminalEvent, canRsvpTo, canSetRole, readMemberQuery, roleName, liminalAccess, liminalHome, liminalHostRedirect, liminalReturnPath, limiconInSession, readReturnCookie, RETURN_COOKIE, isLiminalPath, tabIcons } from "./liminal";

test("Limicon is in session from its first day to its last, inclusive", () => {
  const edition = { firstDay: "2027-03-07", lastDay: "2027-04-03" };
  expect(limiconInSession(edition, "2027-03-06")).toBe(false);
  expect(limiconInSession(edition, "2027-03-07")).toBe(true);
  expect(limiconInSession(edition, "2027-04-03")).toBe(true);
  expect(limiconInSession(edition, "2027-04-04")).toBe(false);
  expect(limiconInSession({ firstDay: "2027-03-07", lastDay: null }, "2027-03-10")).toBe(false);
  expect(limiconInSession(null, "2027-03-10")).toBe(false);
});

describe("liminalAccess", () => {
  const facts = { signedIn: true, deactivated: false, role: null, limiconAdmin: false, limiconMember: false } as const;

  test("any active account is a member who can RSVP, but not to Limicon's dates without a ticket", () => {
    const member = liminalAccess(facts);
    expect(member).toMatchObject({ canRsvp: true, canHost: false, canManage: false });
    expect(canRsvpTo(member, { editionId: null })).toBe(true);
    expect(canRsvpTo(member, { editionId: 1 })).toBe(false);
    expect(canRsvpTo(liminalAccess({ ...facts, limiconMember: true }), { editionId: 1 })).toBe(true);
  });

  test("guests and deactivated accounts can only look", () => {
    expect(liminalAccess({ ...facts, signedIn: false })).toMatchObject({ canRsvp: false, canHost: false });
    expect(liminalAccess({ ...facts, deactivated: true, role: "manager" })).toMatchObject({ canRsvp: false, canHost: false, canManage: false, role: null });
  });

  test("hosts host, managers also manage hosts, and Limicon admins do everything", () => {
    expect(liminalAccess({ ...facts, role: "host" })).toMatchObject({ canHost: true, canManage: false });
    expect(liminalAccess({ ...facts, role: "manager" })).toMatchObject({ canHost: true, canManage: true, canGrantManager: false, canEditAny: false });
    expect(liminalAccess({ ...facts, limiconAdmin: true })).toMatchObject({ canHost: true, canManage: true, canGrantManager: true, canEditAny: true });
  });

  test("managers move people between member and host, and only Limicon admins touch managers", () => {
    const manager = liminalAccess({ ...facts, role: "manager" });
    expect(canSetRole(manager, null, "host")).toBe(true);
    expect(canSetRole(manager, "host", null)).toBe(true);
    expect(canSetRole(manager, "host", "manager")).toBe(false);
    expect(canSetRole(manager, "manager", null)).toBe(false);
    expect(canSetRole(manager, "host", "host")).toBe(false);
    expect(canSetRole(liminalAccess({ ...facts, limiconAdmin: true }), "host", "manager")).toBe(true);
    expect(canSetRole(liminalAccess({ ...facts, role: "host" }), null, "host")).toBe(false);
  });
});

test("signing in returns only to Liminal Calendar's own pages", () => {
  expect(liminalReturnPath("/liminal")).toBe("/liminal");
  const event = "/liminal/events/0f8e2a3c-1b2d-4e5f-8a9b-0c1d2e3f4a5b";
  expect(liminalReturnPath(event)).toBe(event);
  expect(liminalReturnPath("/liminal/handoff/start")).toBeNull();
  expect(liminalReturnPath("//evil.example/liminal")).toBeNull();
  expect(liminalReturnPath("/liminalx")).toBeNull();
  expect(liminalReturnPath("/liminal/../admin?x")).toBeNull();
  expect(readReturnCookie(`tz=x; ${RETURN_COOKIE}=${encodeURIComponent("/liminal/host")}`)).toBe("/liminal/host");
  expect(readReturnCookie(`${RETURN_COOKIE}=%2Fmembers`)).toBeNull();
  expect(readReturnCookie(null)).toBeNull();
});

test("liminalcalendar.com serves Liminal Calendar and sends Limicon's pages to Limicon", () => {
  const go = (href: string) => liminalHostRedirect(new URL(href), "https://limicon.org");
  expect(go("https://liminalcalendar.com/")).toBe("/liminal");
  expect(go("https://www.liminalcalendar.com/?q=x")).toBe("/liminal?q=x");
  expect(go("https://liminalcalendar.com/liminal/events/1")).toBeNull();
  expect(go("https://liminalcalendar.com/liminal.data")).toBeNull();
  expect(go("https://liminalcalendar.com/auth/callback?code=1")).toBeNull();
  expect(go("https://liminalcalendar.com/media/abc.jpg")).toBeNull();
  expect(go("https://liminalcalendar.com/version?build=x")).toBeNull();
  expect(go("https://liminalcalendar.com/versions")).toBe("https://limicon.org/versions");
  expect(go("https://liminalcalendar.com/members/schedule")).toBe("https://limicon.org/members/schedule");
  expect(go("https://liminalcalendar.com/liminalx")).toBe("https://limicon.org/liminalx");
  expect(go("https://limicon.org/")).toBeNull();
});

test("LIMINAL_URL's host, such as a test subdomain, serves Liminal Calendar too", () => {
  const test = "https://app.liminalcalendar.com/liminal";
  const go = (href: string, liminalUrl: string | null) => liminalHostRedirect(new URL(href), "https://limicon.org", liminalUrl);
  expect(go("https://app.liminalcalendar.com/", test)).toBe("/liminal");
  expect(go("https://app.liminalcalendar.com/liminal/events/1", test)).toBeNull();
  expect(go("https://app.liminalcalendar.com/admin", test)).toBe("https://limicon.org/admin");
  expect(go("https://liminalcalendar.com/", test)).toBe("/liminal");
  expect(go("https://app.liminalcalendar.com/", null)).toBeNull();
  expect(go("https://limicon.org/", "https://limicon.org/liminal")).toBeNull();
});

test("Liminal Calendar's home page is LIMINAL_URL, else /liminal on Limicon's address", () => {
  expect(liminalHome("", "https://limicon.org/")).toBe("https://limicon.org/liminal");
  expect(liminalHome(undefined, "https://limicon.org")).toBe("https://limicon.org/liminal");
  expect(liminalHome("https://liminalcalendar.com/liminal/", "https://limicon.org")).toBe("https://liminalcalendar.com/liminal");
});

test("View members reads its search, sort and filter, ignoring anything unknown", () => {
  expect(readMemberQuery(new URLSearchParams(""))).toEqual({ q: "", sort: "name", role: "all" });
  expect(readMemberQuery(new URLSearchParams("q=+Ada+&sort=newest&role=host"))).toEqual({ q: "Ada", sort: "newest", role: "host" });
  expect(readMemberQuery(new URLSearchParams("sort=drop&role=admin"))).toEqual({ q: "", sort: "name", role: "all" });
  expect(roleName(null)).toBe("Member");
  expect(roleName("manager")).toBe("Liminal Calendar Manager");
});

test("an edit on Liminal keeps Limicon's own fields as saved", () => {
  const saved = { ...BLANK_SESSION, title: "Old", sessionTypes: ["fun", "in_person"], recorded: "no", intention: "Rest", imageKey: "x.jpg" };
  const posted = { ...BLANK_SESSION, title: "New", date: "2027-05-06", start: "19:00", sessionTypes: [], intention: "" };
  const merged = mergeLiminalEdit(saved, posted, false);
  expect(merged).toMatchObject({ title: "New", date: "2027-05-06", start: "19:00", sessionTypes: ["fun"], recorded: "no", intention: "Rest", imageKey: "x.jpg", yearRound: true });
  expect(mergeLiminalEdit({ ...saved, sessionTypes: ["fun"] }, posted, true).sessionTypes).toEqual(["fun", "in_person"]);
});

test("A new Liminal event takes only the form's fields, and never Limicon's", () => {
  const posted = { ...BLANK_SESSION, title: "Circle", date: "2027-05-06", start: "19:00", sessionTypes: ["fun"], intention: "Rest", repeat: "weekly", repeatNoEnd: true, sameDetails: false };
  const made = newLiminalEvent(posted, true);
  expect(made).toMatchObject({ title: "Circle", date: "2027-05-06", sessionTypes: ["in_person"], intention: "", recorded: "no", aiAllowed: "no", yearRound: true, repeat: "weekly", repeatNoEnd: true, sameDetails: true });
  expect(checkSessionForm({ ...made, lengthMinutes: "60", timeZone: "America/Chicago", city: "Austin" }, { publish: true, liminal: true, today: "2027-01-01" }).ok).toBe(true);
});

describe("tabIcons", () => {
  test("Liminal Calendar's pages get its own icon", () => {
    for (const path of ["/liminal", "/liminal/", "/liminal/about", "/liminal.data"]) {
      expect(tabIcons(path).ico).toBe("/favicon-liminal.ico");
    }
    expect(isLiminalPath("/liminal/host/new")).toBe(true);
  });

  test("everywhere else gets Limicon's knot", () => {
    for (const path of ["/", "/members", "/admin/inbox", "/liminalish", "/tickets"]) {
      expect(tabIcons(path)).toEqual({ ico: "/favicon.ico", png: "/favicon-32.png", apple: "/apple-touch-icon.png" });
    }
    expect(isLiminalPath("/liminal-old")).toBe(false);
  });
});
