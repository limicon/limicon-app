// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";

import { DOCK_PHONE_VIDEO } from "~/lib/dock";
import { lakeVideo } from "./lake-video";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The lake, on a browser that plays videos only once `allowed`. */
async function lake() {
  const state = { allowed: false, playing: false };
  vi.stubGlobal("fetch", async () => new Response("video"));
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => !state.playing);
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {
    if (!state.allowed) throw new DOMException("Not allowed", "NotAllowedError");
    state.playing = true;
  });
  const video = lakeVideo(DOCK_PHONE_VIDEO, { w: 1024, h: 1536 }, [0.5, 0.5]);
  await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(1));
  return { state, play, video };
}

test("a lake the browser won't start by itself starts with the first tap, and only once", async () => {
  const { state, play, video } = await lake();
  expect(state.playing).toBe(false);
  state.allowed = true;
  document.body.dispatchEvent(new Event("touchend", { bubbles: true }));
  expect(state.playing).toBe(true);
  document.body.click();
  expect(play).toHaveBeenCalledTimes(2);
  video.stop();
});

test("a tap after leaving the page starts nothing", async () => {
  const { state, play, video } = await lake();
  video.stop();
  state.allowed = true;
  document.body.click();
  expect(play).toHaveBeenCalledTimes(1);
});
