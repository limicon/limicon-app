import { expect, test } from "vitest";

import { pickColumns, sortLink } from "./admin-tables";
import { readUserFilters } from "./admin-users";

test("a download has the ticked columns in the table's order, and every column when none are ticked", () => {
  const columns = [{ key: "name" }, { key: "email" }, { key: "tier" }];
  expect(pickColumns(columns, new URLSearchParams("col=tier&col=made-up&col=name"))).toEqual([{ key: "name" }, { key: "tier" }]);
  expect(pickColumns(columns, new URLSearchParams("col=made-up"))).toEqual(columns);
});

test("a heading sorts its own way first, then flips, keeping the page's other filters", () => {
  const params = new URLSearchParams("q=ada&sort=email&dir=asc");
  expect(sortLink(params, "email", { sort: "email", dir: "asc" })).toBe("?q=ada&sort=email&dir=desc");
  expect(sortLink(params, "email", { sort: "email", dir: "desc" })).toBe("?q=ada&sort=email&dir=asc");
  expect(sortLink(params, "price", { sort: "email", dir: "asc" }, "desc")).toBe("?q=ada&sort=price&dir=desc");
});

test("the Users page's filters fall back to their defaults for anything it doesn't know", () => {
  const read = (query: string) => readUserFilters(new URLSearchParams(query));
  const defaults = read("");
  expect(read("ticket=gold&role=r:DROP%20TABLE&account=x&sort=shoe&dir=sideways&page=-3&tier=1.5")).toEqual(defaults);
  expect(defaults).toMatchObject({ tier: null, page: 1, q: "" });
  expect(read("role=r:site_editor&page=2&tier=7&q=%20ada%20")).toMatchObject({ role: "r:site_editor", page: 2, tier: 7, q: "ada" });
  expect(read(`q=${"x".repeat(200)}`).q).toHaveLength(100);
});

test("links from before Orders and Guests joined the Users page still sort the same way", () => {
  const sortOf = (sort: string) => {
    const { sort: by, dir } = readUserFilters(new URLSearchParams({ sort }));
    return [by, dir];
  };
  expect(sortOf("oldest")).toEqual(["newest", "asc"]);
  expect(sortOf("date")).toEqual(sortOf("ordered"));
  expect(sortOf("name")).toEqual(sortOf("first"));
});
