-- How each person last sorted each list they can sort, so it opens that way next time, on any
-- device. A list with no row opens in its default order. `list` is a SortedList in
-- app/lib/list-sort.ts, and `sort` one of that list's own sorts; the app ignores one it no longer
-- offers. Like every table, RLS is enabled with no policies.
create table public.list_sorts (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  list text not null,
  sort text not null,
  primary key (profile_id, list)
);

alter table public.list_sorts enable row level security;
