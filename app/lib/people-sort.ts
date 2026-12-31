/** How the Members list is ordered, as `?sort=` in its address. */
export const PEOPLE_SORTS = [
  { key: "name", label: "Alphabetical" },
  { key: "joined", label: "Most recently joined" },
  { key: "updated", label: "Most recently updated" },
] as const;

export type PeopleSort = (typeof PEOPLE_SORTS)[number]["key"];

/** The sort an address asks for; by name for none, or one that doesn't exist. */
export const peopleSort = (value: string | null): PeopleSort => PEOPLE_SORTS.find((sort) => sort.key === value)?.key ?? "name";

/** The Members list in an order, keeping a keyword filter. By name is the plain address. */
export function peoplePath(sort: PeopleSort, keyword: string | null = null): string {
  const query = new URLSearchParams();
  if (keyword) query.set("keyword", keyword);
  if (sort !== "name") query.set("sort", sort);
  return `/members/people${query.size ? `?${query}` : ""}`;
}
