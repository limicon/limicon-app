// @vitest-environment happy-dom
import { expect, test, vi } from "vitest";

import { ADMIN_ROLE, ADMIN_TEAMS } from "~/lib/admin-roles";
import { show } from "../test/dom";
import { ConfirmButton } from "./confirm-button";
import { RolePicker } from "./role-picker";

const roles = [{ key: ADMIN_ROLE, name: "Admin" }, { key: "host", name: "Host" }, { key: "editor", name: "Editor" }];
const picker = (current: string[], isSelf = false) =>
  show(<RolePicker profileId="p1" person="Ada" current={current} teams={[]} roles={roles} isSelf={isSelf} />);
const values = (sent: { fields: [string, string][] }[], name: string) => sent[0]!.fields.filter(([field]) => field === name).map(([, value]) => value);

test("adding a role saves at once, with no reason asked", async () => {
  const { user, sent, getByRole, queryByRole } = await picker(["host"]);
  const save = getByRole("button", { name: "Save roles" }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  await user.click(getByRole("checkbox", { name: "Editor" }));
  await user.click(save);
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(values(sent, "role")).toEqual(["host", "editor"]);
  expect(queryByRole("dialog")).toBeNull();
});

test("taking a role away asks why, saves nothing if cancelled, and sends the reason", async () => {
  const { user, sent, getByRole, queryByRole } = await picker(["host", "editor"]);
  await user.click(getByRole("checkbox", { name: "Host" }));
  await user.click(getByRole("button", { name: "Save roles" }));
  expect(getByRole("dialog", { name: "Remove role?" }).textContent).toContain("removing Ada from the Host role");
  const remove = () => getByRole("button", { name: "Remove" }) as HTMLButtonElement;
  await user.type(getByRole("textbox", { name: "Reason" }), "   ");
  expect(remove().disabled).toBe(true);
  await user.click(getByRole("button", { name: "Cancel" }));
  expect(queryByRole("dialog")).toBeNull();
  expect(sent).toEqual([]);

  await user.click(getByRole("button", { name: "Save roles" }));
  // The words typed before cancelling are gone.
  await user.type(getByRole("textbox", { name: "Reason" }), "Stepped down");
  await user.click(remove());
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(values(sent, "role")).toEqual(["editor"]);
  expect(values(sent, "reason")).toEqual(["Stepped down"]);
});

test("Admin can be taken away only by the person themselves, and still posts while it's locked", async () => {
  const other = await picker([ADMIN_ROLE]);
  expect((other.getByRole("checkbox", { name: /Admin/ }) as HTMLInputElement).disabled).toBe(true);
  await other.user.click(other.getByRole("checkbox", { name: "Host" }));
  await other.user.click(other.getByRole("button", { name: "Save roles" }));
  await vi.waitFor(() => expect(other.sent).toHaveLength(1));
  expect(values(other.sent, "role")).toEqual([ADMIN_ROLE, "host"]);
  other.unmount();
  expect(((await picker([ADMIN_ROLE], true)).getByRole("checkbox", { name: "Admin" }) as HTMLInputElement).disabled).toBe(false);
});

test("the admin teams are offered while Admin is ticked", async () => {
  const { user, getByRole, queryByRole } = await picker([]);
  const team = () => queryByRole("checkbox", { name: ADMIN_TEAMS[0].name });
  expect(team()).toBeNull();
  await user.click(getByRole("checkbox", { name: "Admin" }));
  expect(team()).not.toBeNull();
});

test("a button that asks first sends nothing when the answer is no", async () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  const sent = vi.fn();
  const { user, getByRole } = await show(
    <form onSubmit={(event) => { event.preventDefault(); sent(); }}><ConfirmButton message="Delete this?">Delete</ConfirmButton></form>,
  );
  await user.click(getByRole("button", { name: "Delete" }));
  expect(confirm).toHaveBeenCalledWith("Delete this?");
  expect(sent).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(getByRole("button", { name: "Delete" }));
  expect(sent).toHaveBeenCalledTimes(1);
});
