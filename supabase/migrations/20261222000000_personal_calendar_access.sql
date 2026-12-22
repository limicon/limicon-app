-- What each admin let the console read of their own Google calendar (docs/feature-admin-console.md →
-- Schedule): 'full' for event names and times, 'busy' for only when they're taken. The default is what
-- a row without it was given.
alter table public.personal_calendars
  add column access text not null default 'full' check (access in ('full', 'busy'));
