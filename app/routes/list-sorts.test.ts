import { expect, test } from "vitest";

import { connectTestApp } from "../test/app";

const { inApp } = connectTestApp();

/** Every list that can be sorted, with where its loader says the order it opened in. */
const LISTS = [
  { page: "/members/people", route: "routes/members/people", first: "name", pick: "sort=joined", then: "joined", back: "sort=name" },
  { page: "/members/community", route: "routes/members/community", first: "activity", pick: "sort=newest", then: "newest", back: "sort=activity" },
  { page: "/liminal/members", route: "routes/liminal/members", first: "name", pick: "sort=role", then: "role", back: "sort=name" },
  { page: "/admin/users", route: "routes/admin/users", first: "newest.desc", pick: "sort=ordered&dir=asc", then: "ordered.asc", back: "sort=newest&dir=desc" },
];

test.each(LISTS)("$page opens in its default order, then in the one each person last used", ({ page, route, first, pick, then, back }) => inApp(async (app) => {
  const [ada, bo] = [await app.admin(), await app.admin()];
  const order = async (who: typeof ada, query = "") => {
    const data = (await app.as(who).get(`${page}${query && `?${query}`}`)).data(route);
    if (typeof data.sort === "string") return data.sort;
    const { sort, dir } = data.filters ?? data.query;
    return dir ? `${sort}.${dir}` : sort;
  };
  expect(await order(ada)).toBe(first);
  expect(await order(ada, pick)).toBe(then);
  expect(await order(ada)).toBe(then);
  // A search, and an order the page doesn't have, leave it as it was.
  await order(ada, "q=zq");
  await order(ada, "sort=nonsense");
  expect(await order(ada)).toBe(then);
  expect(await order(bo)).toBe(first);
  expect(await order(ada, back)).toBe(first);
  expect(await order(ada)).toBe(first);
}));
