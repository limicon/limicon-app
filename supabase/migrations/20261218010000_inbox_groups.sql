-- Groups the team inbox can email by name (docs/feature-admin-console.md → Groups). Like every
-- table, RLS is enabled with no policies.
create table public.inbox_groups (
  id uuid primary key default gen_random_uuid(),
  -- Typed into the To box in place of an address, so it can't look like one.
  name text not null check (char_length(name) between 3 and 80 and name !~ '@'),
  -- 'team' is the Organizing Team, which everyone holding a role is in by themselves.
  built_in text unique check (built_in in ('team')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- A deleted group's row stays, so its emails still say who they went to and can't be answered
  -- into nowhere; its people are erased.
  deleted_at timestamptz
);

create unique index inbox_groups_name on public.inbox_groups (lower(name)) where deleted_at is null;

alter table public.inbox_groups enable row level security;

-- Who's in a group: an account, or an address without one.
create table public.inbox_group_people (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.inbox_groups (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  email text check (char_length(email) between 3 and 254 and email = lower(email)),
  -- For the Organizing Team only: someone with a role who was taken out, and stays out.
  removed boolean not null default false,
  added_at timestamptz not null default now(),
  check ((profile_id is null) <> (email is null)),
  check (not removed or profile_id is not null),
  unique (group_id, profile_id),
  unique (group_id, email)
);

create index inbox_group_people_profile on public.inbox_group_people (profile_id) where profile_id is not null;

alter table public.inbox_group_people enable row level security;

-- The group an email went to, when it went to one: replies go to its people at the time.
alter table public.inbox_threads add column group_id uuid references public.inbox_groups (id) on delete set null;

insert into public.inbox_groups (name, built_in) values ('Limicon Organizing Team', 'team');
