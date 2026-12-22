import { describe, expect, test } from "vitest";

import { readImageUpload } from "./image-upload.server";
import { PHOTO_MAX_BYTES } from "./media";
import { PNG, pngFile } from "../test/media";

const upload = (file?: File | string, init: RequestInit = {}) => {
  const body = new FormData();
  if (file !== undefined) body.append("file", file);
  return readImageUpload(new Request("http://localhost/upload/photo", { method: "POST", body, ...init }));
};

describe("reading an uploaded picture", () => {
  test("takes the kinds it knows, whatever case the name is in, and names the type itself", async () => {
    expect(await upload(new File([PNG], "Me.PNG", { type: "text/html" }))).toMatchObject({ ok: true, ext: "png", contentType: "image/png" });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array<number>(12).fill(0)]);
    expect(await upload(new File([jpeg], "me.jpg"))).toMatchObject({ ok: true, ext: "jpg", contentType: "image/jpeg" });
  });

  test("refuses anything that isn't a picture, going by its first bytes as well as its name", async () => {
    const cases = [
      [undefined, "Choose a picture."],
      ["me.png", "Choose a picture."],
      [new File([], "me.png"), "Choose a picture."],
      [new File(["<svg/>"], "me.svg", { type: "image/svg+xml" }), "Use a PNG, JPEG, GIF or WebP image."],
      [new File([PNG], "me"), "Use a PNG, JPEG, GIF or WebP image."],
      [new File(["%PDF-1.7"], "me.png", { type: "image/png" }), "That file isn't the image its name says. Try another."],
      [new File([PNG], "me.gif", { type: "image/gif" }), "That file isn't the image its name says. Try another."],
    ] as const;
    for (const [file, error] of cases) expect(await upload(file)).toEqual({ ok: false, error, status: 400 });
  });

  test("takes one of exactly 5 MB and refuses a byte more, or a body too big to read", async () => {
    expect(await upload(pngFile("big.png", PHOTO_MAX_BYTES))).toMatchObject({ ok: true });
    const tooBig = { ok: false, error: "Pictures can be up to 5 MB.", status: 413 };
    expect(await upload(pngFile("bigger.png", PHOTO_MAX_BYTES + 1))).toEqual(tooBig);
    expect(await upload(pngFile(), { headers: { "Content-Length": String(PHOTO_MAX_BYTES * 2) } })).toEqual(tooBig);
  });

  test("takes only a POST", async () => {
    expect(await upload(pngFile(), { method: "PUT" })).toMatchObject({ ok: false, status: 405 });
  });
});
