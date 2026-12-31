import { expect, test } from "vitest";

import { rowClick } from "./row-link";

const plain = { closest: () => null };
const control = { closest: () => ({}) };
const click = { target: plain, row: true, newTab: false, selecting: false };

test("a click on a row opens its page, in a new tab with Command or Control", () => {
  expect(rowClick(click)).toBe("open");
  expect(rowClick({ ...click, newTab: true })).toBe("new-tab");
});

test("a row's own controls, pop-ups and text being selected are left alone", () => {
  expect(rowClick({ ...click, target: control })).toBeNull();
  expect(rowClick({ ...click, row: false })).toBeNull();
  expect(rowClick({ ...click, selecting: true })).toBeNull();
});
