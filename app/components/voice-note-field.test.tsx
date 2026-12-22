// @vitest-environment happy-dom
import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest";

import { VOICE_MAX_BYTES, VOICE_MAX_SECONDS } from "~/lib/voice-notes";
import { show } from "../test/dom";
import { VoiceNoteField } from "./voice-note-field";

/** A microphone, which is on while its track is live. */
class Microphone {
  live = true;
  recorder: Recorder | null = null;
  getTracks = () => [{ stop: () => { this.live = false; void this.recorder?.stop(); } }];
}
/** The browser's recorder: it hands over the sound, then says it stopped, also when its microphone goes off. */
class Recorder {
  static isTypeSupported = (type: string) => type === "audio/mp4";
  mimeType = "audio/mp4";
  state = "inactive";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  constructor(readonly stream: Microphone) { stream.recorder = this; }
  start() { this.state = "recording"; }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["sound"]) });
    this.onstop?.();
  }
}

let microphones: Microphone[];
let allow: () => Promise<Microphone>;
const upload = vi.fn();
let append: MockInstance<(name: string, value: Blob, filename?: string) => void>;
const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  microphones = [];
  allow = async () => {
    const microphone = new Microphone();
    microphones.push(microphone);
    return microphone;
  };
  append = vi.spyOn(FormData.prototype, "append");
  vi.stubGlobal("MediaRecorder", Recorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => allow() } });
  upload.mockReset().mockImplementation(async () => Response.json({ key: "voice/new.m4a" }));
  vi.stubGlobal("fetch", upload);
});
afterEach(() => vi.useRealTimers());

async function field(initialKey: string | null = null) {
  const onBusy = vi.fn();
  const page = await show(<form><VoiceNoteField name="voice" label="Voice note" help="Say it." initialKey={initialKey} onBusy={onBusy} /></form>);
  const click = (name: string | RegExp) => fireEvent.click(page.getByRole("button", { name }));
  return { ...page, onBusy, click, key: () => new FormData(page.container.querySelector("form")!).get("voice") };
}
const uploadedName = () => append.mock.calls[0]![2];

test("records, uploads when stopped, and posts the stored recording's key, holding Send meanwhile", async () => {
  const { click, key, onBusy, getByText } = await field();
  click(/Record a voice note/);
  await wait();
  expect(onBusy).toHaveBeenLastCalledWith(true);
  await wait(65_000);
  getByText(/Recording 1:05/);
  click(/Stop/);
  expect(onBusy).toHaveBeenLastCalledWith(true);
  await wait();
  expect(uploadedName()).toBe("voice-note.m4a");
  expect(key()).toBe("voice/new.m4a");
  expect(onBusy).toHaveBeenLastCalledWith(false);
  expect(microphones.map((m) => m.live)).toEqual([false]);
});

test("stops by itself at the longest a note can be", async () => {
  const { click, key } = await field();
  click(/Record a voice note/);
  await wait();
  await wait(VOICE_MAX_SECONDS * 1000);
  await wait();
  expect(key()).toBe("voice/new.m4a");
});

test("leaving mid-recording turns the microphone off and uploads nothing", async () => {
  const { click, unmount } = await field();
  click(/Record a voice note/);
  await wait();
  unmount();
  await wait();
  expect(microphones[0]!.live).toBe(false);
  expect(upload).not.toHaveBeenCalled();
});

test("allowing the microphone after leaving the page doesn't start recording", async () => {
  const microphone = new Microphone();
  let say!: (stream: Microphone) => void;
  allow = () => new Promise((resolve) => (say = resolve));
  const { click, unmount } = await field();
  click(/Record a voice note/);
  unmount();
  say(microphone);
  await wait();
  expect(microphone.live).toBe(false);
  expect(upload).not.toHaveBeenCalled();
});

test("a double click on Record starts one recording, so stopping it leaves no microphone on", async () => {
  const { click } = await field();
  click(/Record a voice note/);
  click(/Record a voice note/);
  await wait();
  click(/Stop/);
  await wait();
  expect(microphones.map((m) => m.live)).toEqual([false]);
  expect(upload).toHaveBeenCalledTimes(1);
});

test("a refused microphone, a file too big and a failed upload each say so, and keep the note there was", async () => {
  const { click, key, getByRole, getByLabelText, onBusy } = await field("voice/old.m4a");
  const alert = () => getByRole("alert").textContent;
  allow = () => Promise.reject(new Error("NotAllowedError"));
  click("Record again");
  await wait();
  expect(alert()).toMatch(/microphone/);

  const choose = (file: File) => fireEvent.change(getByLabelText("Upload a recording", { selector: "input" }), { target: { files: [file] } });
  const big = new File(["x"], "memo.m4a");
  Object.defineProperty(big, "size", { value: VOICE_MAX_BYTES + 1 });
  choose(big);
  await wait();
  expect(alert()).toMatch(/up to 25 MB/);
  expect(upload).not.toHaveBeenCalled();

  upload.mockResolvedValueOnce(Response.json({ error: "That isn't a recording." }, { status: 400 }));
  choose(new File(["x"], "memo.m4a"));
  await wait();
  expect(alert()).toBe("That isn't a recording.");
  expect(key()).toBe("voice/old.m4a");
  expect(onBusy).toHaveBeenLastCalledWith(false);

  vi.stubGlobal("confirm", () => true);
  click("Remove voice note");
  expect(key()).toBe("");
});
