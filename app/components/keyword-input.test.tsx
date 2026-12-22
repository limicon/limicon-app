// @vitest-environment happy-dom
import { expect, test } from "vitest";

import { show } from "../test/dom";
import { KeywordInput } from "./keyword-input";

test("Enter and commas make keywords, each once, and words still in the box are posted too", async () => {
  const { user, container, getByRole, sent } = await show(<form><KeywordInput name="interests" label="Interests" help="" initial={["Art"]} /></form>);
  const posted = () => [...new FormData(container.querySelector("form")!)].map(([name, value]) => `${name}=${String(value)}`);
  const box = getByRole("textbox", { name: "Interests" });
  await user.type(box, "dreams{Enter}art,rest");
  expect(posted()).toEqual(["interests=Art", "interests=dreams", "interestsDraft=rest"]);
  expect(sent).toEqual([]);
  await user.clear(box);
  await user.type(box, "{Backspace}");
  expect(posted()).toEqual(["interests=Art", "interestsDraft="]);
});
