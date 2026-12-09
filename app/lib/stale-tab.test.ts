import { describe, expect, test } from "vitest";

import {
  CHECK_GAP_MS,
  DISMISS_FOR_MS,
  documentLoadPath,
  isStaleBuild,
  parseDismissedAt,
  shouldCheckVersion,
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
