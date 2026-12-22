// @vitest-environment happy-dom
import { expect, test } from "vitest";

import { show } from "../test/dom";
import { CheckboxDropdown } from "./checkbox-dropdown";

const people = [{ value: "a", label: "Ada" }, { value: "b", label: "Bo" }, { value: "c", label: "Cy" }];
const open = (page: Awaited<ReturnType<typeof show>>) => page.container.querySelector("details")!.open;

function dropdown(options = people, defaultValues = ["b"]) {
  return show(
    <form>
      <CheckboxDropdown name="who" label="People" options={options} defaultValues={defaultValues} emptyText="Nobody" />
      <button type="button">Elsewhere</button>
    </form>,
  );
}
const ticked = (page: Awaited<ReturnType<typeof show>>) => new FormData(page.container.querySelector("form")!).getAll("who");

test("names who's ticked on its button, and submits them whether it's open or not", async () => {
  const page = await dropdown();
  const button = page.container.querySelector("summary")!;
  expect(button.textContent).toContain("Bo");
  expect(ticked(page)).toEqual(["b"]);

  await page.user.click(page.getByRole("checkbox", { name: "Ada" }));
  expect(button.textContent).toContain("Ada, Bo");
  await page.user.click(page.getByRole("checkbox", { name: "Ada" }));
  await page.user.click(page.getByRole("checkbox", { name: "Bo" }));
  expect(button.textContent).toContain("Nobody");
  expect(ticked(page)).toEqual([]);
});

test("Select all ticks everyone, then nobody, and is offered only for a list worth it", async () => {
  const page = await dropdown();
  await page.user.click(page.getByRole("checkbox", { name: "Select all" }));
  expect(ticked(page)).toEqual(["a", "b", "c"]);
  await page.user.click(page.getByRole("checkbox", { name: "Select all" }));
  expect(ticked(page)).toEqual([]);
  page.unmount();
  expect((await dropdown(people.slice(0, 2))).queryByRole("checkbox", { name: "Select all" })).toBeNull();
});

test("closes on a click elsewhere, once that click has landed, or on Escape, but not on a click inside", async () => {
  const page = await dropdown();
  const summary = page.container.querySelector("summary")!;
  await page.user.click(summary);
  expect(open(page)).toBe(true);
  await page.user.click(page.getByRole("checkbox", { name: "Cy" }));
  expect(open(page)).toBe(true);

  // Still open as the mouse goes down: closing would move the button from under it.
  await page.user.pointer({ keys: "[MouseLeft>]", target: page.getByRole("button", { name: "Elsewhere" }) });
  expect(open(page)).toBe(true);
  await page.user.pointer({ keys: "[/MouseLeft]" });
  expect(open(page)).toBe(false);

  await page.user.click(summary);
  await page.user.keyboard("{Escape}");
  expect(open(page)).toBe(false);
  expect(document.activeElement).toBe(summary);
});
