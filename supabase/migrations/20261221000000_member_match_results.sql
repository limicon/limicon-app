-- Each member's matches for the day (docs/feature-network-map.md → Daily matches). The first
-- opening of the Matches tab on a day, in the member's own time zone, runs matching and saves the
-- result here; opening it again that day shows the saved one. `source_hash` is the hash of the
-- member's own profile text, so editing their profile runs matching again the same day. Only
-- server code reads it, and only for its own member; it's rebuilt each day, so the archive doesn't
-- keep it. Choosing less than full AI integration deletes the row, like the stored vector.
create table public.member_match_results (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  day date not null,
  source_hash text not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.member_match_results enable row level security;
