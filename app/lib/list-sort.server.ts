/** Remembers how each person last sorted each list (app/lib/list-sort.ts), in `list_sorts`. */
import type { Db } from "./db.server";
import { chooseSort, type SortedList } from "./list-sort";

/** How someone last sorted a list, or null if they never have. */
export async function getSavedSort(db: Db, profileId: string, list: SortedList): Promise<string | null> {
  const [row] = await db<{ sort: string }[]>`select sort from public.list_sorts where profile_id = ${profileId} and list = ${list}`;
  return row?.sort ?? null;
}

/** Remembers a sort. Locks the profile, so one being deleted at that moment is skipped. */
export async function saveSort(db: Db, profileId: string, list: SortedList, sort: string): Promise<void> {
  await db`
    insert into public.list_sorts (profile_id, list, sort)
    select id, ${list}, ${sort} from public.profiles where id = ${profileId} for key share
    on conflict (profile_id, list) do update set sort = excluded.sort
  `;
}

/** The sort a list opens with for someone, given what its address asks for, remembering a new choice. */
export async function openSort<T extends string>(
  db: Db, profileId: string, list: SortedList, sorts: readonly T[], asked: string | null,
): Promise<T> {
  const { sort, isNew } = chooseSort(sorts, asked, await getSavedSort(db, profileId, list));
  if (isNew) await saveSort(db, profileId, list, sort);
  return sort;
}
