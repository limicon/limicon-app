// @vitest-environment happy-dom
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { show } from "../test/dom";

/*
 * Whether the tab is stale is kept outside React, for the life of the page, so each test loads the
 * modules afresh.
 */
async function load() {
  vi.resetModules();
  const [{ NewVersionBanner }, tab] = await Promise.all([import("./new-version-banner"), import("./use-stale-tab")]);
  return { NewVersionBanner, ...tab };
}
const HOUR = 3_600_000;
const DISMISSED = "limicon-new-version-dismissed";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2030-01-01T09:00:00Z") });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

test("a new build shows the banner; dismissed, it stays away for eight hours, then returns with the member", async () => {
  const { NewVersionBanner, noteLiveBuild } = await load();
  const { queryByRole, getByRole } = await show(<NewVersionBanner />);
  expect(queryByRole("status")).toBeNull();
  act(() => noteLiveBuild("another-build"));
  expect(getByRole("status").textContent).toContain("A new version of the app is ready");
  fireEvent.click(getByRole("button", { name: "Dismiss" }));
  expect(queryByRole("status")).toBeNull();

  vi.setSystemTime(Date.now() + 7 * HOUR);
  fireEvent.focus(window);
  expect(queryByRole("status")).toBeNull();
  vi.setSystemTime(Date.now() + HOUR);
  fireEvent.focus(window);
  expect(queryByRole("status")).not.toBeNull();
});

test("a dismissal in another page load counts, and with storage off the banner still shows and dismisses", async () => {
  localStorage.setItem(DISMISSED, String(Date.now() - HOUR));
  const first = await load();
  const page = await show(<first.NewVersionBanner />);
  act(() => first.noteLiveBuild("another-build"));
  expect(page.queryByRole("status")).toBeNull();
  page.unmount();

  vi.stubGlobal("localStorage", { getItem() { throw new Error("off"); }, setItem() { throw new Error("off"); } });
  const second = await load();
  const { getByRole, queryByRole } = await show(<second.NewVersionBanner />);
  act(() => second.noteLiveBuild("another-build"));
  fireEvent.click(getByRole("button", { name: "Dismiss" }));
  expect(queryByRole("status")).toBeNull();
  vi.unstubAllGlobals();
});

test("the tab asks which build is live at most every ten minutes, and not at all while another check reports it", async () => {
  const { checkLiveBuild, startLiveBuildPoll } = await load();
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetch);
  await checkLiveBuild();
  expect(fetch).not.toHaveBeenCalled();
  vi.setSystemTime(Date.now() + 10 * 60_000);
  const stop = startLiveBuildPoll();
  await checkLiveBuild();
  expect(fetch).not.toHaveBeenCalled();
  stop();
  await checkLiveBuild();
  await checkLiveBuild();
  expect(fetch).toHaveBeenCalledTimes(1);
  await checkLiveBuild({ force: true });
  expect(fetch).toHaveBeenCalledTimes(2);
});
