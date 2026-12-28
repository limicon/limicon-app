// @vitest-environment happy-dom
import { fireEvent } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { ORIGINAL_WORDING } from "~/lib/registration-wording";

import { show } from "../test/dom";
import { RegistrationClosed } from "./registration-closed";

const dived = vi.fn();
const page = (
  <>
    <a href="/tickets" onClick={dived}>Register</a>
    <a href="/tickets" className="lc-limi">The cave</a>
    <a href="/tickets?step=contact" onClick={(event) => event.preventDefault()}>A later step</a>
    <p>Elsewhere</p>
    <RegistrationClosed wording={ORIGINAL_WORDING} />
  </>
);
const NAME = "Registration hasn't opened yet";
const over = (element: Element) => fireEvent.pointerOver(element, { pointerType: "mouse" });
const rest = () => new Promise((resolve) => setTimeout(resolve, 500));

test("clicking Register says registration hasn't opened, and takes an email for the mailing list instead of diving", async () => {
  const { user, sent, getByRole, getByText, findByText } = await show(page, { answer: () => ({ joined: true }) });
  await user.click(getByText("Register"));
  expect(document.activeElement).toBe(getByRole("dialog", { name: NAME }));
  expect(dived).not.toHaveBeenCalled();
  await user.type(getByRole("textbox", { name: "Email address" }), "ada@example.org");
  await user.click(getByRole("button", { name: "Join" }));
  await findByText("Thanks! You're on the list.");
  expect(sent[0]).toMatchObject({ path: "/mailing-list", fields: expect.arrayContaining([["email", "ada@example.org"]]) });
});

test("Escape or its X closes it and goes back to what was clicked, the cave too", async () => {
  const { user, queryByRole, getByRole, getByText } = await show(page);
  await user.click(getByText("Register"));
  await user.keyboard("{Escape}");
  expect(queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(getByText("Register"));
  await user.click(getByText("The cave"));
  await user.click(getByRole("button", { name: "Close" }));
  expect(queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(getByText("The cave"));
});

test("a mouse resting on Register opens it once; it stays until it's closed, then waits for a click", async () => {
  const { user, queryByRole, getByText } = await show(page);
  over(getByText("Register"));
  over(getByText("Elsewhere"));
  await rest();
  expect(queryByRole("dialog")).toBeNull();

  over(getByText("Register"));
  await rest();
  over(getByText("Elsewhere"));
  await rest();
  expect(queryByRole("dialog", { name: NAME })).not.toBeNull();

  await user.keyboard("{Escape}");
  over(getByText("Register"));
  await rest();
  expect(queryByRole("dialog")).toBeNull();
  await user.click(getByText("Register"));
  expect(queryByRole("dialog")).not.toBeNull();
});

test("leaves the cave to a click, and links to later steps alone", async () => {
  const { user, queryByRole, getByText } = await show(page);
  over(getByText("The cave"));
  await rest();
  expect(queryByRole("dialog")).toBeNull();
  await user.click(getByText("A later step"));
  expect(queryByRole("dialog")).toBeNull();
});
