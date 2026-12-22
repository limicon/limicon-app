import { describe, expect, test } from "vitest";

import {
  CHECK_GAP_MS,
  DISMISS_FOR_MS,
  documentLoadPath,
  isStaleBuild,
  lastRequestWasSubmission,
  navigationToResume,
  parseDismissedAt,
  RESUME_WITHIN_MS,
  shouldCheckVersion,
  shouldReloadErrorPage,
  shouldShowNewVersionBanner,
} from "./stale-tab";

const tab = "2026-12-03T10:00:00.000Z";
const location = { pathname: "/members/schedule", search: "?view=mine", hash: "#today" };

describe("spotting a replaced build", () => {
  test("call a tab stale only when the server reports a different build", () => {
    expect(isStaleBuild(tab, "2026-12-03T11:00:00.000Z")).toBe(true);
    expect(isStaleBuild(tab, tab)).toBe(false);
  });

  test("ignore a response without a build", () => {
    expect(isStaleBuild(tab, undefined)).toBe(false);
    expect(isStaleBuild(tab, "")).toBe(false);
    expect(isStaleBuild(tab, 42)).toBe(false);
  });
});

describe("how often a tab asks", () => {
  const due = { now: 1_000 + CHECK_GAP_MS, lastCheckedAt: 1_000, stale: false, polled: false };

  test("wait the gap since the last check", () => {
    expect(shouldCheckVersion({ ...due, now: due.now - 1 })).toBe(false);
    expect(shouldCheckVersion(due)).toBe(true);
  });

  test("stop asking once the tab knows it's stale", () => {
    expect(shouldCheckVersion({ ...due, stale: true })).toBe(false);
  });

  test("leave it to a poll that already reports the live build", () => {
    expect(shouldCheckVersion({ ...due, polled: true })).toBe(false);
  });
});

describe("the new-version banner", () => {
  test("show only on a stale tab", () => {
    expect(shouldShowNewVersionBanner(true, null, 5_000)).toBe(true);
    expect(shouldShowNewVersionBanner(false, null, 5_000)).toBe(false);
  });

  test("stay away for a while after it's dismissed, then come back", () => {
    expect(shouldShowNewVersionBanner(true, 1_000, 1_000 + DISMISS_FOR_MS - 1)).toBe(false);
    expect(shouldShowNewVersionBanner(true, 1_000, 1_000 + DISMISS_FOR_MS)).toBe(true);
  });

  test("read the stored dismissal time, treating anything odd as none", () => {
    expect(parseDismissedAt("1764756000000")).toBe(1764756000000);
    expect(parseDismissedAt(null)).toBeNull();
    expect(parseDismissedAt("")).toBeNull();
    expect(parseDismissedAt("soon")).toBeNull();
  });
});

describe("loading the next page whole", () => {
  test("turn a stale tab's page navigation into a page load, keeping its query and anchor", () => {
    expect(documentLoadPath(true, { state: "loading", location })).toBe("/members/schedule?view=mine#today");
  });

  test("leave a current tab's navigation alone", () => {
    expect(documentLoadPath(false, { state: "loading", location })).toBeNull();
  });

  test("leave form posts alone, before and after the action runs", () => {
    expect(documentLoadPath(true, { state: "submitting", formMethod: "POST", location })).toBeNull();
    expect(documentLoadPath(true, { state: "loading", formMethod: "POST", location })).toBeNull();
  });

  test("do nothing while no navigation is underway", () => {
    expect(documentLoadPath(true, { state: "idle" })).toBeNull();
  });
});

describe("reloading an error page", () => {
  const failed = { stale: true, afterSubmission: false, build: tab, reloadedFrom: null };

  test("reload a stale tab's error, once for its build", () => {
    expect(shouldReloadErrorPage(failed)).toBe(true);
    expect(shouldReloadErrorPage({ ...failed, reloadedFrom: "2026-12-16T10:00:00.000Z" })).toBe(true);
    expect(shouldReloadErrorPage({ ...failed, reloadedFrom: tab })).toBe(false);
  });

  test("leave a current tab's error, and one that follows a form, alone", () => {
    expect(shouldReloadErrorPage({ ...failed, stale: false })).toBe(false);
    expect(shouldReloadErrorPage({ ...failed, afterSubmission: true })).toBe(false);
  });

  test("know a form was the last thing sent, by page or by fetcher, until the next page", () => {
    const idle = { state: "idle" } as const;
    expect(lastRequestWasSubmission(false, { state: "submitting", formMethod: "POST", location }, [])).toBe(true);
    expect(lastRequestWasSubmission(false, idle, [{ formMethod: "post" }])).toBe(true);
    expect(lastRequestWasSubmission(true, idle, [])).toBe(true);
    expect(lastRequestWasSubmission(true, { state: "loading", location }, [])).toBe(false);
  });

  test("don't take a search form or a background load for a submission", () => {
    expect(lastRequestWasSubmission(false, { state: "loading", formMethod: "GET", location }, [])).toBe(false);
    expect(lastRequestWasSubmission(false, { state: "idle" }, [{}])).toBe(false);
  });
});

describe("resuming a navigation a reload cut off", () => {
  const at = 50_000;
  const stored = (over: object = {}) => JSON.stringify({ from: "/", to: "/sign-in", at, ...over });

  test("go on to where the tab was going, from the page it was on, moments later", () => {
    expect(navigationToResume(stored(), "/", at + 500, "reload")).toBe("/sign-in");
    expect(navigationToResume(stored(), "/", at + RESUME_WITHIN_MS, "reload")).toBe("/sign-in");
  });

  test("not once it's too old, or from another page, or to the same page", () => {
    expect(navigationToResume(stored(), "/", at + RESUME_WITHIN_MS + 1, "reload")).toBeNull();
    expect(navigationToResume(stored(), "/about", at + 500, "reload")).toBeNull();
    expect(navigationToResume(stored({ to: "/" }), "/", at + 500, "reload")).toBeNull();
    expect(navigationToResume(stored(), "/", at - 1, "reload")).toBeNull();
  });

  test("not on a page the member opened themselves meanwhile, or came back to", () => {
    for (const loadType of ["navigate", "back_forward", "prerender", undefined]) {
      expect(navigationToResume(stored(), "/", at + 500, loadType)).toBeNull();
    }
  });

  test("only to a path on this site", () => {
    expect(navigationToResume(stored({ to: "https://example.com/" }), "/", at + 500, "reload")).toBeNull();
    expect(navigationToResume(stored({ to: "//example.com/" }), "/", at + 500, "reload")).toBeNull();
  });

  test("ignore anything unreadable", () => {
    expect(navigationToResume(null, "/", at, "reload")).toBeNull();
    expect(navigationToResume("not json", "/", at, "reload")).toBeNull();
    expect(navigationToResume(JSON.stringify({ from: "/" }), "/", at, "reload")).toBeNull();
  });
});
