// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { SOUND_KEY } from "../lib/site-sound";
import { show } from "../test/dom";

/** A browser's sound that plays nothing and counts what was started: the lake loops, bottles and the dive don't. */
function stubSound() {
  const started: string[] = [];
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const node = (more = {}) => ({ connect: (to: unknown) => to, disconnect: vi.fn(), gain: param(), ...more });
  const sound = { started, state: "suspended", at: [] as number[], ends: [] as (() => void)[] };
  vi.stubGlobal("AudioContext", class {
    currentTime = 0;
    destination = node();
    createGain = () => node();
    createBufferSource = () => {
      const source: Record<string, any> = node({ stop: vi.fn() });
      source.start = (at: number) => {
        started.push(source.loop ? "lake" : "effect");
        if (!source.loop) sound.at.push(at), sound.ends.push(() => source.onended());
      };
      return source;
    };
    decodeAudioData = async () => ({});
    resume = async () => void (sound.state = "running");
    suspend = async () => void (sound.state = "suspended");
  });
  return sound;
}

/** The page's sound afresh, as after a reload: its player and choice live outside any component. */
async function reload() {
  vi.resetModules();
  return { ...(await import("./site-sound")), ...(await import("./lake-sound")) };
}

let clicked = false;
beforeEach(() => {
  clicked = true;
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("lake")));
  Object.defineProperty(navigator, "userActivation", { configurable: true, get: () => ({ hasBeenActive: clicked }) });
});
afterEach(() => vi.unstubAllGlobals());

test("swimming on through registration sounds, unless the visitor chose silence", async () => {
  const sound = stubSound();
  const { playSwim, chooseSound } = await reload();
  await playSwim();
  expect(sound.started).toEqual(["effect"]);
  chooseSound("off");
  await playSwim();
  expect(sound.started).toEqual(["effect"]);
});

test("bottles and the dive sound without anyone turning sound on, and rest afterwards", async () => {
  const sound = stubSound();
  const { playBottle, playDive } = await reload();
  await playBottle();
  expect(sound.started).toEqual(["effect"]);
  expect(sound.state).toBe("running");
  await playDive(1.65);
  // The recording starts early enough for its splash to land as the dive meets the water.
  expect(sound.at[1]).toBeGreaterThan(1.1);
  expect(sound.at[1]).toBeLessThanOrEqual(1.65 - 0.35);
  sound.ends[0]!();
  expect(sound.state).toBe("running");
  sound.ends[1]!();
  expect(sound.state).toBe("suspended");
});

test("a sound that's too slow to arrive is left out, not played late", async () => {
  const sound = stubSound();
  vi.stubGlobal("fetch", vi.fn(() => new Promise((done) => setTimeout(() => done(new Response("slow")), 400))));
  const { playBottle } = await reload();
  await playBottle();
  expect([sound.started, sound.state]).toEqual([[], "suspended"]);
});

test("the sounds download ahead of the click, but not for someone who turned them off", async () => {
  stubSound();
  const { readyEffects, playBottle } = await reload();
  readyEffects();
  await playBottle();
  expect(vi.mocked(fetch).mock.calls.map(([src]) => src)).toEqual(["/images/dock/bottle.m4a", "/images/dock/dive.m4a"]);
  localStorage.setItem(SOUND_KEY, "off");
  vi.mocked(fetch).mockClear();
  (await reload()).readyEffects();
  expect(fetch).not.toHaveBeenCalled();
});

test("the button adds the lake, then silences bottles and the dive too, and is remembered", async () => {
  const sound = stubSound();
  const { LakeSoundButton, playBottle } = await reload();
  const { user, getByRole, unmount } = await show(<LakeSoundButton />);
  await user.click(getByRole("button", { name: "Play the lake's sound" }));
  await vi.waitFor(() => expect(sound.started).toEqual(["lake"]));
  await user.click(getByRole("button", { name: "Turn all sound off" }));
  await playBottle();
  expect(sound.started).toEqual(["lake"]);
  unmount();

  const later = await reload();
  const again = await show(<later.LakeSoundButton />);
  await later.playDive(2);
  expect(sound.started).toEqual(["lake"]);
  await again.user.click(again.getByRole("button", { name: "Turn the sound on" }));
  await vi.waitFor(() => expect(sound.started).toEqual(["lake", "lake"]));
  await later.playBottle();
  expect(sound.started).toContain("effect");
});

test("the lake someone chose last time waits for their first click, which may be the button's", async () => {
  const sound = stubSound();
  localStorage.setItem(SOUND_KEY, "lake");
  clicked = false;
  const { LakeSoundButton, playBottle } = await reload();
  const { user, getByRole } = await show(<><LakeSoundButton /><p>Lake</p></>);
  const button = getByRole("button", { name: "Play the lake's sound" });
  await playBottle();
  expect(sound.started).toEqual([]);
  await user.click(button);
  await vi.waitFor(() => expect(sound.started).toEqual(["lake"]));
  expect(button.getAttribute("aria-label")).toBe("Turn all sound off");
});

test("a lake that can't load leaves the clicks as they were", async () => {
  const sound = stubSound();
  vi.stubGlobal("fetch", vi.fn(async (src: string) => new Response("sound", { status: src.includes("home-loop") ? 500 : 200 })));
  const { LakeSoundButton, playBottle } = await reload();
  const { user, getByRole, findByRole } = await show(<LakeSoundButton />);
  await user.click(getByRole("button", { name: "Play the lake's sound" }));
  await findByRole("button", { name: "Play the lake's sound" });
  await playBottle();
  expect(sound.started).toContain("effect");
  expect(sound.started).not.toContain("lake");
});
