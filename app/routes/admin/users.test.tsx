// @vitest-environment happy-dom
import type { ComponentProps } from "react";
import { expect, test } from "vitest";

import { readUserFilters } from "~/lib/admin-users";
import { show } from "../../test/dom";
import AdminUsers from "./users";

test("filtering keeps a reversed order, and picking another sort starts in its own direction", async () => {
  const loaderData = {
    filters: readUserFilters(new URLSearchParams("sort=email&dir=desc")),
    roles: [], isAdmin: false, canResubscribe: false, viewerId: "", done: null, year: null, users: [], total: 0, tiers: [], summary: null,
  };
  const { user, getByRole, getByLabelText } = await show(<AdminUsers {...({ loaderData } as unknown as ComponentProps<typeof AdminUsers>)} />);
  const sends = () => new FormData(getByRole("search") as HTMLFormElement).get("dir");
  expect(sends()).toBe("desc");
  await user.selectOptions(getByLabelText("Sort"), "first");
  expect(sends()).toBeNull();
  await user.selectOptions(getByLabelText("Sort"), "email");
  expect(sends()).toBe("desc");
});
