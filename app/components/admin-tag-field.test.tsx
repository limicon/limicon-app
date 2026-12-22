// @vitest-environment happy-dom
import { useState } from "react";
import { expect, test, vi } from "vitest";

import { show } from "../test/dom";
import { AdminTagField } from "./admin-tag-field";

const admins = [{ id: "a", name: "Ada Lovelace" }, { id: "b", name: "Bo Diaz" }, { id: "c", name: "Cy Adams" }];

async function field(initial: string[] = [], people: Parameters<typeof AdminTagField>[0]["admins"] = admins) {
  const sent = vi.fn();
  const page = await show(
    <form onSubmit={(event) => { event.preventDefault(); sent(); }}>
      <label htmlFor="who">Who</label>
      <AdminTagField id="who" name="who" admins={people} initial={initial} />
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

test("teams are offered, posted apart from people, and stay when nobody is on them any more", async () => {
  const people = admins.map((a) => ({ ...a, teams: a.id === "b" ? ["tech"] : [] }));
  const { user, input, tagged, container, getByRole, getAllByRole, queryByRole } = await field(["organizing", "a"], people);
  const posted = (name: string) => new FormData(container.querySelector("form")!).getAll(name);
  expect(posted("team")).toEqual(["organizing"]);
  await user.type(input, "@team");
  expect(getAllByRole("option").map((o) => o.textContent)).toEqual(["Tech Team · everyone on it"]);
  await user.click(getByRole("option"));
  expect([posted("team"), posted("teams"), tagged()]).toEqual([["organizing", "tech"], ["1"], ["a"]]);
  await user.type(input, "team");
  expect(queryByRole("option")).toBeNull();
  await user.click(getByRole("button", { name: "Remove Organizing Team" }));
  expect(posted("team")).toEqual(["tech"]);
});

test("teams aren't offered, or posted, where people's teams aren't given", async () => {
  const { user, input, queryByRole, container } = await field();
  await user.type(input, "organizing");
  expect(queryByRole("option")).toBeNull();
  expect(new FormData(container.querySelector("form")!).has("teams")).toBe(false);
});

test("someone tagged who leaves the list while the form is open is taken off, and the form stays up", async () => {
  function Page() {
    const [listed, setListed] = useState(admins);
    return (
      <form>
        <AdminTagField id="who" name="who" admins={listed} initial={["a", "b"]} />
        <button type="button" onClick={() => setListed(admins.slice(1))}>Reload the list</button>
      </form>
    );
  }
  const { container, user, getByRole } = await show(<Page />);
  const tagged = () => new FormData(container.querySelector("form")!).getAll("who");
  expect(tagged()).toEqual(["a", "b"]);
  await user.click(getByRole("button", { name: "Reload the list" }));
  expect(tagged()).toEqual(["b"]);
});
