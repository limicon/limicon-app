// @vitest-environment happy-dom
import { act, render } from "@testing-library/react";
import { createRoutesStub, useLoaderData } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import "../test/dom";
import { useScheduleRefresh } from "./schedule-refresh";
import { useReloadOn } from "./use-reload-on";

/*
 * The two checks that keep an open page current: a chat's every five seconds, the calendar's every
 * ten. `version` is what the server has; the page reloads its data to catch up with it.
 */
let version: string;
let loads: number;
const checks = vi.fn();

function Chat() {
  useReloadOn("/members/alerts?chat=c1", "version", useLoaderData<string>());
  return null;
}
function Calendar() {
  useScheduleRefresh(useLoaderData<string>());
  return null;
}

async function open(Page: () => null) {
  const Stub = createRoutesStub([{ path: "/", Component: Page, loader: () => (loads++, version), HydrateFallback: () => null }]);
  const page = render(<Stub />);
  await wait(0);
  return page;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const setVisibility = (state: string) => vi.spyOn(document, "visibilityState", "get").mockReturnValue(state as DocumentVisibilityState);

beforeEach(() => {
  vi.useFakeTimers();
  version = "1";
  loads = 0;
  checks.mockReset().mockImplementation(async () => Response.json({ version }));
  vi.stubGlobal("fetch", checks);
  setVisibility("visible");
});
afterEach(() => vi.useRealTimers());

for (const { name, Page, every, address } of [
  { name: "a chat", Page: Chat, every: 5_000, address: "/members/alerts?chat=c1" },
  { name: "the calendar", Page: Calendar, every: 10_000, address: "/members/schedule/version" },
]) {
  test(`${name} reloads once something changed, and not again until something else does`, async () => {
    await open(Page);
    expect(loads).toBe(1);
    await wait(every);
    expect(checks.mock.calls.map(([url]) => url)).toEqual([address]);
    expect(loads).toBe(1);

    version = "2";
    await wait(every);
    expect(loads).toBe(2);
    await wait(every * 3);
    expect(loads).toBe(2);
  });

  test(`${name} isn't checked in a hidden tab, and is as soon as the tab comes back`, async () => {
    await open(Page);
    setVisibility("hidden");
    await wait(every * 4);
    expect(checks).not.toHaveBeenCalled();

    version = "2";
    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(0);
    expect(loads).toBe(2);
  });

  test(`${name} carries on after a check fails`, async () => {
    await open(Page);
    version = "2";
    checks.mockRejectedValueOnce(new TypeError("offline"));
    checks.mockResolvedValueOnce(new Response("Deploying", { status: 503 }));
    await wait(every * 2);
    expect(loads).toBe(1);
    await wait(every);
    expect(loads).toBe(2);
  });

  test(`${name} stops being checked when the member leaves, and drops an answer still on its way`, async () => {
    const page = await open(Page);
    let answer!: (response: Response) => void;
    checks.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await wait(every);
    page.unmount();
    answer(Response.json({ version: "2" }));
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(every * 3);
    expect(checks).toHaveBeenCalledTimes(1);
    expect(loads).toBe(1);
  });
}
