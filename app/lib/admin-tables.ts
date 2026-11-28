/**
 * Helpers for the console's sortable tables and their CSV downloads.
 */

export type SortDir = "asc" | "desc";

/** The columns ticked in a download form, in table order; every column when none are. */
export function pickColumns<C extends { key: string }>(columns: readonly C[], query: URLSearchParams): C[] {
  const wanted = new Set(query.getAll("col"));
  const picked = columns.filter((c) => wanted.has(c.key));
  return picked.length ? picked : [...columns];
}

/**
 * The address a sortable heading links to: the same page sorted by `key`, ascending first and
 * flipping direction when it's already the sort.
 */
export function sortLink(params: URLSearchParams, key: string, current: { sort: string; dir: SortDir }, firstDir: SortDir = "asc") {
  const next = new URLSearchParams(params);
  next.set("sort", key);
  next.set("dir", current.sort === key ? (current.dir === "asc" ? "desc" : "asc") : firstDir);
  return `?${next}`;
}
