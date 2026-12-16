-- AI matching (docs/feature-profiles.md → Finding members and My matches). Members choose in
-- Settings whether AI may read their profile: for the AI Filter on All members and for View my
-- matches. It's on by default; members who turn it off are never sent to an AI service and their
-- stored vector is deleted.
alter table public.profiles add column ai_matching boolean not null default true;

create extension if not exists vector with schema extensions;

-- One row per member whose profile may be matched: its vector from Workers AI's Qwen3 embedding
-- model, the hash of the profile text it was made from (so only changed profiles are embedded
-- again), and where Claude placed their location on the map, for sorting matches by distance.
-- Only server code reads it; it's rebuilt from profiles, so the archive doesn't keep it.
create table public.profile_matching (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  source_hash text not null,
  embedding extensions.vector(1024) not null,
  -- The location text the coordinates were found for; null coordinates mean it wasn't placed.
  location text,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  updated_at timestamptz not null default now()
);

alter table public.profile_matching enable row level security;
