// @vitest-environment happy-dom
import { act, fireEvent } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { NO_ADDITIONS } from "~/lib/form-builder";
import { wordingFor } from "~/lib/form-wording";
import { CONTENT_MAX_BYTES, PART_BYTES } from "~/lib/session-content";
import { show } from "../test/dom";
import { ContentQuestions } from "./session-content-questions";

/** Each upload request as its step and part, such as "part 2". */
let steps: string[];
/** What a step answers in place of success, once for each entry. */
let failures: Record<string, (() => Response | Promise<Response>)[]>;

beforeEach(() => {
  steps = [];
  failures = {};
  vi.stubGlobal("fetch", async (url: string, { signal }: RequestInit) => {
    const query = new URL(url, "http://x").searchParams;
    const step = [query.get("step"), query.get("part")].filter(Boolean).join(" ");
    steps.push(step);
    signal?.throwIfAborted();
    const failure = failures[step]?.shift();
    if (failure) return failure();
    if (step === "start") return Response.json({ key: "content/k1", uploadId: "u/1" });
    expect([query.get("key"), query.get("uploadId")]).toEqual(["content/k1", "u/1"]);
    return Response.json({ etag: `e${query.get("part")}` });
  });
});

type Saved = NonNullable<Parameters<typeof ContentQuestions>[0]["saved"]>;
async function questions(saved: Partial<Saved> | null = null) {
  const onBusy = vi.fn();
  const page = await show(
    <form>
      <ContentQuestions wording={wordingFor("session-content", null)} additions={NO_ADDITIONS} errors={{}} onBusy={onBusy}
        saved={saved && ({ files: [], recordingFiles: [], recordingLink: null, ...saved } as Saved)} />
    </form>,
  );
  const picker = (at = 0) => page.container.querySelectorAll<HTMLInputElement>("input[type=file]")[at]!;
  const choose = (file: File, at = 0) => act(async () => { fireEvent.change(picker(at), { target: { files: [file] } }); });
  const posted = (name: string) => new FormData(page.container.querySelector("form")!).getAll(name).map((v) => JSON.parse(String(v)) as unknown);
  return { ...page, onBusy, choose, posted, picker };
}
/** A file of `size` bytes, without holding them. */
function fileOf(size: number, name = "slides.pdf") {
  const file = new File(["x"], name);
  Object.defineProperty(file, "size", { value: size });
  return file;
}

test("a large file uploads in parts, then posts its stored key with the form, which waits for it", async () => {
  const { choose, posted, onBusy, findByRole } = await questions();
  await choose(fileOf(PART_BYTES * 2 + 1));
  await findByRole("button", { name: /Remove slides.pdf/ });
  expect(steps).toEqual(["start", "part 1", "part 2", "part 3", "complete"]);
  expect(posted("file")).toEqual([{ key: "content/k1", name: "slides.pdf", size: PART_BYTES * 2 + 1 }]);
  expect(onBusy.mock.calls.map(([busy]) => busy)).toEqual([false, true, false]);
});

test("a part that fails is sent again, up to three times, and then what was stored is freed", async () => {
  const broken = () => Response.json({ error: "Storage is busy." }, { status: 503 });
  failures["part 1"] = [broken, broken];
  const { choose, posted, findByRole, onBusy } = await questions();
  await choose(fileOf(10));
  await findByRole("button", { name: /Remove slides.pdf/ });
  expect(steps).toEqual(["start", "part 1", "part 1", "part 1", "complete"]);

  steps = [];
  failures["part 1"] = [broken, broken, broken];
  await choose(fileOf(10, "more.pdf"));
  expect((await findByRole("alert")).textContent).toBe("Storage is busy.");
  expect(steps).toEqual(["start", "part 1", "part 1", "part 1", "abort"]);
  expect(posted("file")).toHaveLength(1);
  expect(onBusy).toHaveBeenLastCalledWith(false);
});

test("cancelling, or leaving the page, stops the upload and frees its parts without an error", async () => {
  let answer!: () => void;
  const slow = () => new Promise<Response>((resolve) => (answer = () => resolve(Response.json({ etag: "e" }))));
  failures["part 1"] = [slow];
  const { user, choose, posted, findByRole, queryByRole, unmount } = await questions();
  await choose(fileOf(PART_BYTES * 2));
  await user.click(await findByRole("button", { name: "Cancel upload" }));
  await act(async () => answer());
  await vi.waitFor(() => expect(steps).toEqual(["start", "part 1", "part 2", "abort"]));
  expect(queryByRole("alert")).toBeNull();
  expect(posted("file")).toEqual([]);

  steps = [];
  failures["part 1"] = [slow];
  await choose(fileOf(PART_BYTES * 2));
  unmount();
  answer();
  await vi.waitFor(() => expect(steps.at(-1)).toBe("abort"));
  expect(steps).not.toContain("complete");
});

test("a file of the wrong kind, an empty one or one too big is refused before anything uploads", async () => {
  const { choose, getByRole } = await questions();
  for (const [file, says] of [
    [fileOf(10, "virus.exe"), /type of file can't be added/],
    [fileOf(0), /empty/],
    [fileOf(CONTENT_MAX_BYTES + 1), /Files can be up to/],
  ] as const) {
    await choose(file);
    expect(getByRole("alert").textContent).toMatch(says);
  }
  expect(steps).toEqual([]);
});

test("recordings already uploaded aren't sent while their box is unticked, and come back when it's ticked again", async () => {
  const recording = { key: "content/r", name: "talk.mp4", size: 5, role: "video" };
  const { user, posted, container } = await questions({ recordingFiles: [recording] as never });
  const box = container.querySelector<HTMLInputElement>("input[name=recordingKinds][value=file]")!;
  expect(posted("recordingFile")).toEqual([recording]);
  await user.click(box);
  expect(posted("recordingFile")).toEqual([]);
  await user.click(box);
  expect(posted("recordingFile")).toEqual([recording]);
});
