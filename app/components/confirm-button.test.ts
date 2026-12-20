import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";

import { ConfirmButton } from "./confirm-button";

const html = (message: string | null, disabled = false) =>
  renderToString(createElement(ConfirmButton, { message, disabled, name: "intent", value: "delete" }, "Delete"));

test("the server sends a button that asks first turned off, so an early click can't skip the question", () => {
  expect(html("Delete this?")).toMatch(/<button[^>]* disabled=""/);
});

test("a button with nothing to ask works before the page's scripts load, unless it's turned off", () => {
  expect(html(null)).toMatch(/<button[^>]* type="submit"/);
  expect(html(null)).not.toContain("disabled");
  expect(html(null, true)).toContain('disabled=""');
});
