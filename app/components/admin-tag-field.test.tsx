// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { AdminTagField } from "./admin-tag-field";

const admins = [{ id: "a", name: "Ada Lovelace" }, { id: "b", name: "Bo Diaz" }, { id: "c", name: "Cy Adams" }];

async function field(initial: string[] = []) {
  const sent = vi.fn();
  const page = await show(
    <form onSubmit={(event) => { event.preventDefault(); sent(); }}>
      <label htmlFor="who">Who</label>
      <AdminTagField id="who" name="who" admins={admins} initial={initial} />
      <button type="submit">Send report</button>
    </form>,
  );
  const tagged = () => new FormData(page.container.querySelector("form")!).getAll("who");
  return { ...page, sent, tagged, input: page.getByRole("combobox", { name: "Who" }) as HTMLInputElement };
}

test("tags admins from the keyboard, offers no one twice, and takes them off again", async () => {
  const { user, input, tagged, getAllByRole, getByRole, sent } = await field();
  await user.type(input, "ada");
  expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Ada Lovelace", "Cy Adams"]);
  await user.keyboard("{ArrowUp}{Enter}");
  expect(tagged()).toEqual(["c"]);
  await user.type(input, "ada");
  expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Ada Lovelace"]);
  await user.click(getByRole("option"));
  expect(tagged()).toEqual(["c", "a"]);
  await user.click(getByRole("button", { name: "Remove Cy Adams" }));
  expect(tagged()).toEqual(["a"]);
  expect(sent).not.toHaveBeenCalled();
});

test("Enter on a name no admin has, or with the list closed, doesn't send the report half written", async () => {
  const { user, input, sent, getByText } = await field();
  await user.type(input, "zed{Enter}");
  getByText("No admin by that name.");
  await user.clear(input);
  await user.type(input, "ada{Escape}{Enter}");
  expect(sent).not.toHaveBeenCalled();
});

test("someone tagged earlier who's no longer an admin is left out", async () => {
  expect((await field(["gone", "b"])).tagged()).toEqual(["b"]);
});
