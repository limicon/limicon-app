-- When each member looks at the Members page, for its "Joined since you last looked" section
-- (docs/feature-profiles.md). `looked_at` is when they last opened it, and `previous_look_at` when
-- their visit before this one ended, null until they've come back once. Like every table, RLS is
-- enabled with no policies.
create table public.members_page_looks (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  looked_at timestamptz not null default now(),
  previous_look_at timestamptz
);

alter table public.members_page_looks enable row level security;
