// @vitest-environment happy-dom
import { fireEvent, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { RegistrationClosed } from "./registration-closed";

const dived = vi.fn();
const page = (
  <>
    <a href="/tickets" onClick={dived}>Register</a>
    <a href="/tickets" className="lc-limi">The cave</a>
    <a href="/tickets?step=contact" onClick={(event) => event.preventDefault()}>A later step</a>
    <p>Elsewhere</p>
    <RegistrationClosed />
  </>
);
const NAME = "Registration has not yet opened";

test("clicking Register says registration hasn't opened, and takes an email for the mailing list instead of diving", async () => {
  const { user, sent, getByRole, getByText, findByText } = await show(page, { answer: () => ({ joined: true }) });
  await user.click(getByText("Register"));
  const popUp = getByRole("dialog", { name: NAME });
  expect(document.activeElement).toBe(popUp);
  expect(dived).not.toHaveBeenCalled();
  await user.type(getByRole("textbox", { name: "Email address" }), "ada@example.org");
  await user.click(getByRole("button", { name: "Join" }));
  await findByText("Thanks! You're on the list.");
  expect(sent[0]).toMatchObject({ path: "/mailing-list", fields: expect.arrayContaining([["email", "ada@example.org"]]) });
});

test("Escape closes it and goes back to Register; a click elsewhere closes it too", async () => {
  const { user, queryByRole, getByText } = await show(page);
  await user.click(getByText("Register"));
  await user.keyboard("{Escape}");
  expect(queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(getByText("Register"));
  await user.click(getByText("The cave"));
  expect(queryByRole("dialog")).not.toBeNull();
  await user.click(getByText("Elsewhere"));
  expect(queryByRole("dialog")).toBeNull();
});

test("a mouse resting on Register opens it, and leaving closes it unless someone is typing", async () => {
  const { queryByRole, findByRole, getByRole, getByText } = await show(page);
  const over = (element: Element) => fireEvent.pointerOver(element, { pointerType: "mouse" });
  const pause = () => new Promise((resolve) => setTimeout(resolve, 450));
  over(getByText("Register"));
  await findByRole("dialog", { name: NAME });
  over(getByText("Elsewhere"));
  await waitFor(() => expect(queryByRole("dialog")).toBeNull());

  over(getByText("Register"));
  await findByRole("dialog");
  getByRole("textbox", { name: "Email address" }).focus();
  over(getByText("Elsewhere"));
  await pause();
  expect(queryByRole("dialog")).not.toBeNull();
});

test("leaves the cave to a click, and links to later steps alone", async () => {
  const { user, queryByRole, getByText } = await show(page);
  fireEvent.pointerOver(getByText("The cave"), { pointerType: "mouse" });
  await new Promise((resolve) => setTimeout(resolve, 250));
  expect(queryByRole("dialog")).toBeNull();
  await user.click(getByText("A later step"));
  expect(queryByRole("dialog")).toBeNull();
});
