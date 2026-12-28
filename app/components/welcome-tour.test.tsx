// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { TOUR_STOPS } from "~/lib/tour-stops";

import { TourAsk, WelcomeTour } from "./welcome-tour";

async function tour(start = 0) {
  const heard = { onStop: vi.fn(), onEnd: vi.fn(), onFinish: vi.fn() };
  return { ...(await show(<WelcomeTour start={start} {...heard} />)), ...heard };
}

test("each stop takes the focus and is saved, so the tour can be picked up where it was left", async () => {
  const { user, onStop, getByRole, queryByRole } = await tour();
  expect(queryByRole("button", { name: "Back" })).toBeNull();
  await user.click(getByRole("button", { name: "Next" }));
  expect(document.activeElement).toBe(getByRole("heading", { name: TOUR_STOPS[1]!.title }));
  await user.click(getByRole("button", { name: "Back" }));
  expect(onStop.mock.calls).toEqual([[1], [0]]);
});

test("skipping ends the tour, and its last button finishes it", async () => {
  const skipped = await tour(3);
  await skipped.user.click(skipped.getByRole("button", { name: "Skip the tour" }));
  expect([skipped.onEnd.mock.calls.length, skipped.onFinish.mock.calls.length]).toEqual([1, 0]);
  skipped.unmount();
  // A stop saved when the tour was longer opens on the last one there is now.
  const finished = await tour(999);
  await finished.user.click(finished.getByRole("button", { name: "See who's here" }));
  expect([finished.onEnd.mock.calls.length, finished.onFinish.mock.calls.length]).toEqual([0, 1]);
});

test("the question before the tour takes only its Yes as a yes", async () => {
  const ask = async () => {
    const heard = { onYes: vi.fn(), onNo: vi.fn() };
    return { ...(await show(<TourAsk name="Dreamy" {...heard} />)), ...heard };
  };
  const yes = await ask();
  await yes.user.keyboard("{Enter}");
  expect([yes.onYes.mock.calls.length, yes.onNo.mock.calls.length]).toEqual([1, 0]);
  yes.unmount();
  const closed = await ask();
  // Escape closes the dialog in a browser.
  (closed.getByRole("dialog") as HTMLDialogElement).close();
  expect([closed.onYes.mock.calls.length, closed.onNo.mock.calls.length]).toEqual([0, 1]);
});
