// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { shrinkImage } from "./image-shrink";

/** What the browser makes of the redrawn picture. */
let redrawn: Blob | null;
const photo = (type = "image/jpeg", name = "beach.jpeg") => new File(["a much longer original"], name, { type, lastModified: 5 });

beforeEach(() => {
  redrawn = new Blob(["small"], { type: "image/jpeg" });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 4096, height: 2048, close() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(redrawn));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a photo goes up smaller, under a name that matches its type, with its date", async () => {
  const small = await shrinkImage(photo());
  expect([small.name, small.type, small.size, small.lastModified]).toEqual(["beach.jpg", "image/jpeg", 5, 5]);
});

test("a photo whose type the picker left blank is read by its name", async () => {
  expect((await shrinkImage(photo(""))).name).toBe("beach.jpg");
});

test("the original goes up when redrawing doesn't help: no smaller, another type, nothing back, or a picture that can't open", async () => {
  const original = photo();
  redrawn = new Blob(["x".repeat(original.size)], { type: "image/jpeg" });
  expect(await shrinkImage(original)).toBe(original);
  redrawn = new Blob(["s"], { type: "image/png" });
  expect(await shrinkImage(original)).toBe(original);
  redrawn = null;
  expect(await shrinkImage(original)).toBe(original);
  vi.stubGlobal("createImageBitmap", async () => { throw new Error("InvalidStateError"); });
  expect(await shrinkImage(original)).toBe(original);
});

test("a GIF goes up untouched, so it keeps moving", async () => {
  const gif = photo("image/gif", "wave.gif");
  expect(await shrinkImage(gif)).toBe(gif);
});
