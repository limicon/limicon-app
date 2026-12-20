-- The Organizing Team's own calendar (docs/feature-admin-console.md → Schedule): events, who's invited,
-- and their copies on the Limicon Admin Google calendar. Like every table, RLS is enabled with no
-- policies.
create table public.admin_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- The zone it was set in, which Google shows beside the guest's own.
  time_zone text not null,
  meeting_link text check (char_length(meeting_link) <= 2000),
  description text check (char_length(description) <= 8000),
  -- A repeating event is one row holding its first time; its dates are worked out as they're read, in
  -- its own zone. `skipped` are dates taken out of it: deleted, or changed on their own.
  repeats text check (repeats in ('daily', 'weekly', 'biweekly', 'monthly')),
  repeats_until date,
  skipped date[] not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (repeats is not null or repeats_until is null)
);

create index admin_events_starts_at on public.admin_events (starts_at);

-- A guest is an admin, one of the inbox's groups, or an address. A group's people are looked up
-- each time, so someone who joins it is invited to what's still ahead.
create table public.admin_event_guests (
  event_id uuid not null references public.admin_events (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  group_id uuid references public.inbox_groups (id) on delete cascade,
  email text check (email = lower(email) and char_length(email) <= 320),
  check (num_nonnulls(profile_id, group_id, email) = 1),
  unique nulls not distinct (event_id, profile_id, group_id, email)
);

-- Events waiting to be sent to Google, as calendar_sync_queue is for sessions. No foreign key, so a
-- deleted event stays queued until it's off the calendar.
create table public.admin_event_sync (
  event_id uuid primary key,
  queued_at timestamptz not null default now(),
  claimed_until timestamptz,
  attempts integer not null default 0,
  last_error text
);

-- What Google was last sent for each event: a hash of its content, its guests' addresses, and when
-- its last date ends.
create table public.admin_event_sent (
  event_id uuid primary key,
  content_hash text not null,
  guests text not null,
  ends_at timestamptz not null,
  synced_at timestamptz not null default now()
);

-- Google calendars the app made for itself, by what they're for.
create table public.app_calendars (
  key text primary key,
  calendar_id text not null
);

-- Which other calendars each person left showing on the Schedule page.
create table public.admin_schedule_shows (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  limicon boolean not null default false,
  liminal boolean not null default false,
  own boolean not null default true
);

-- Admins' own Google calendars, shown to them alone beside the team's. The refresh token is
-- encrypted with a key only the Worker holds (app/lib/personal-calendar.server.ts). No events are kept.
create table public.personal_calendars (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  token_sealed text not null,
  connected_at timestamptz not null default now(),
  -- Set when Google stops accepting the token, so the page asks them to connect again.
  broken boolean not null default false
);

alter table public.admin_events enable row level security;
alter table public.admin_event_guests enable row level security;
alter table public.admin_event_sync enable row level security;
alter table public.admin_event_sent enable row level security;
alter table public.app_calendars enable row level security;
alter table public.admin_schedule_shows enable row level security;
alter table public.personal_calendars enable row level security;

-- The teams' groups go by the teams' own names, unless someone has renamed them or taken the name.
update public.inbox_groups g set name = v.name
from (values ('organizing', 'Organizing Team'), ('tech', 'Tech Team')) v (team, name)
where g.team = v.team and g.name = 'Limicon ' || v.name
  and not exists (select 1 from public.inbox_groups o where lower(o.name) = lower(v.name) and o.deleted_at is null);
