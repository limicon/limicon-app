-- The Limicon Admin Google calendar can be changed in Google too, and the app reads those changes back
-- (docs/feature-calendaring.md → The Organizing Team's events).

-- What Google's events can have: whole days, held as midnights in `time_zone`, and somewhere to meet.
alter table public.admin_events
  add column all_day boolean not null default false,
  add column place text check (char_length(place) <= 500);

-- The event's id on Google, for one made there; null means the one made from its own id. `snapshot` is
-- what Google held after the last send or read, so a later difference is a change made on Google.
alter table public.admin_event_sent
  add column google_id text,
  add column snapshot text;
create unique index admin_event_sent_google_id on public.admin_event_sent ((coalesce(google_id, replace(event_id::text, '-', ''))));

-- Where reading a calendar's changes left off, and a claim so two runs don't read at once.
alter table public.app_calendars
  add column sync_token text,
  add column reading_until timestamptz,
  add column read_failures integer not null default 0;

-- Google's repeating events whose rule the app can't hold, such as every weekday. Their dates are
-- kept as events of their own, for the next 90 days, and looked up again each day.
create table public.admin_google_series (
  google_id text primary key,
  refreshed_at timestamptz
);
alter table public.admin_google_series enable row level security;
