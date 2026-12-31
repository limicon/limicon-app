/** How the Members list is ordered, as `?sort=` in its address. The first is the default. */
export const PEOPLE_SORTS = [
  { key: "name", label: "Alphabetical" },
  { key: "joined", label: "Most recently joined" },
  { key: "updated", label: "Most recently updated" },
] as const;

export type PeopleSort = (typeof PEOPLE_SORTS)[number]["key"];

/**
 * The Members list in an order, keeping a keyword filter. Every order is named, since the plain
 * address opens the one the member last used (app/lib/list-sort.ts).
 */
export function peoplePath(sort: PeopleSort, keyword: string | null = null): string {
  const query = new URLSearchParams();
  if (keyword) query.set("keyword", keyword);
  query.set("sort", sort);
  return `/members/people?${query}`;
}
