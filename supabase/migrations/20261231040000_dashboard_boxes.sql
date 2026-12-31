-- The Members home dashboard's boxes (docs/feature-profiles.md → Dashboard).

-- When a member last changed what their profile says, for sorting Members by most recently updated.
-- `updated_at` won't do: it also moves when they change a setting. It isn't a change anyone made by
-- hand, so the archive skips it, like the other columns named here.
alter table public.profiles add column profile_edited_at timestamptz;

drop trigger log_change_write on public.profiles;
create trigger log_change_write after insert or update on public.profiles
  for each row execute function public.log_change('updated_at', 'schedule_layout', 'time_zone', 'home_seen_at', 'previous_visit_at', 'profile_edited_at');

-- The closest there is for profiles saved before now.
update public.profiles set profile_edited_at = updated_at;

-- What members send with Co-Creation Meeting Input, for the Organizing Team to read at a meeting.
-- Deleting an account keeps its suggestions, without a name.
create table public.co_creation_submissions (
  id uuid primary key default gen_random_uuid(),
  edition_id bigint not null references public.editions (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index co_creation_submissions_edition on public.co_creation_submissions (edition_id, created_at desc);

alter table public.co_creation_submissions enable row level security;
