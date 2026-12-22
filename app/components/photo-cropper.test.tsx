// @vitest-environment happy-dom
import { act, fireEvent } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { ImageUploadField } from "./image-upload-field";

let opens: boolean;
/** Finishes preparing the photo, as the browser does a moment after it's asked. */
let prepared: () => void;
const upload = vi.fn();

beforeEach(() => {
  opens = true;
  vi.stubGlobal("Image", class {
    src = "";
    naturalWidth = 400;
    naturalHeight = 200;
    decode = () => (opens ? Promise.resolve() : Promise.reject(new Error("EncodingError")));
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, drawImage() {} } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => { prepared = () => done(new Blob(["jpeg"], { type: "image/jpeg" })); });
  upload.mockReset().mockImplementation(async () => Response.json({ url: "/media/00000000-0000-4000-8000-000000000001.jpg" }));
  vi.stubGlobal("fetch", upload);
  Element.prototype.scrollIntoView = () => {};
});

async function field() {
  const saved = vi.fn();
  const page = await show(
    // happy-dom counts a slider as invalid, which would keep the form from being submitted at all.
    <form noValidate onSubmit={(event) => { if (event.defaultPrevented) return; event.preventDefault(); saved(); }}>
      <ImageUploadField name="photo" initialKey="photos/old.jpg" label="Your photo" endpoint="/upload/photo" crop="square" />
      <button type="submit">Save</button>
    </form>,
  );
  const choose = () => act(async () => {
    fireEvent.change(page.container.querySelector("input[type=file]")!, { target: { files: [new File(["x"], "me.heic")] } });
  });
  return { ...page, saved, choose, key: () => new FormData(page.container.querySelector("form")!).get("photo") };
}

test("a photo is placed, then uploaded, and the form waits for it", async () => {
  let answer!: () => void;
  upload.mockImplementation(() => new Promise((resolve) => (answer = () => resolve(Response.json({ url: "/media/00000000-0000-4000-8000-000000000001.jpg" })))));
  const { user, choose, key, saved, getByRole, findByRole, queryByRole } = await field();
  await choose();
  await user.click(getByRole("button", { name: "Save" }));
  expect((await findByRole("alert")).textContent).toMatch(/Finish placing your photo/);

  await user.click(getByRole("button", { name: "Use this photo" }));
  await act(async () => prepared());
  expect(queryByRole("dialog")).toBeNull();
  await user.click(getByRole("button", { name: "Save" }));
  expect((await findByRole("alert")).textContent).toMatch(/Wait for the photo/);
  expect(saved).not.toHaveBeenCalled();

  await vi.waitFor(() => expect(answer).toBeDefined());
  await act(async () => answer());
  await vi.waitFor(() => expect(key()).toBe("00000000-0000-4000-8000-000000000001.jpg"));
  await user.click(getByRole("button", { name: "Save" }));
  expect(saved).toHaveBeenCalledTimes(1);
});

test("cancelling keeps the photo there was, even while the new one is being prepared", async () => {
  const { user, choose, key, getByRole, queryByRole } = await field();
  await choose();
  await user.click(getByRole("button", { name: "Use this photo" }));
  await user.click(getByRole("button", { name: "Cancel" }));
  await act(async () => prepared());
  expect(queryByRole("dialog")).toBeNull();
  expect(upload).not.toHaveBeenCalled();
  expect(key()).toBe("photos/old.jpg");
});

test("the arrow keys move the photo within its frame, unless the whole photo is fitted", async () => {
  const { user, choose, getByRole, container } = await field();
  await choose();
  const left = () => (container.querySelector("dialog img") as HTMLElement).style.left;
  const start = left();
  fireEvent.keyDown(getByRole("group", { name: "Photo position" }), { key: "ArrowRight" });
  const moved = left();
  expect(moved).not.toBe(start);
  // It can't be moved past its own edge, which would leave part of the frame empty.
  for (let i = 0; i < 60; i++) fireEvent.keyDown(getByRole("group", { name: "Photo position" }), { key: "ArrowRight", shiftKey: true });
  expect(left()).toBe("12.5%");
  await user.click(getByRole("checkbox", { name: /Fit the whole photo/ }));
  const fitted = left();
  fireEvent.keyDown(getByRole("group", { name: "Photo position" }), { key: "ArrowLeft" });
  expect(left()).toBe(fitted);
});

test("a photo the browser can't open, or the server refuses, says so and leaves the old one", async () => {
  opens = false;
  const { user, choose, key, getByRole, findByRole } = await field();
  await choose();
  expect((await findByRole("alert")).textContent).toMatch(/can't open that photo/);
  expect((getByRole("button", { name: "Use this photo" }) as HTMLButtonElement).disabled).toBe(true);
  await user.click(getByRole("button", { name: "Cancel" }));

  opens = true;
  upload.mockResolvedValue(Response.json({ error: "That photo is too big." }, { status: 413 }));
  await choose();
  await user.click(getByRole("button", { name: "Use this photo" }));
  await act(async () => prepared());
  expect((await findByRole("alert")).textContent).toBe("That photo is too big.");
  expect(key()).toBe("photos/old.jpg");
});
