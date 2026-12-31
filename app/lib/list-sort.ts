/**
 * Which order a sortable list opens in. An address that names a sort (`?sort=`) wins and becomes
 * the person's remembered one; an address without one resumes it; and someone who has never sorted
 * the list gets its default. `app/lib/list-sort.server.ts` keeps what's remembered.
 */

/** The lists people can sort, as `list_sorts.list` names them. */
export type SortedList = "members" | "community" | "admin_users" | "liminal_members";

/**
 * The sort to open with, from a list's `sorts`, whose first is the default, and whether it's a new
 * choice to remember. An asked-for sort that doesn't exist opens the default and changes nothing.
 */
export function chooseSort<T extends string>(sorts: readonly T[], asked: string | null, saved: string | null): { sort: T; isNew: boolean } {
  const known = (value: string | null) => sorts.find((sort) => sort === value);
  if (!asked) return { sort: known(saved) ?? sorts[0]!, isNew: false };
  const sort = known(asked);
  return { sort: sort ?? sorts[0]!, isNew: sort !== undefined && sort !== saved };
}
