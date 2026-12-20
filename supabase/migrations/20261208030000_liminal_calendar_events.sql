-- The Liminal Calendar Google calendar (docs/feature-liminal-calendar.md, LIM-17). A session can
-- now have a shared event on two calendars, Limicon Schedule and Liminal Calendar, so what the
-- sync sent is recorded per calendar: 'schedule', 'liminal', or 'invites' for members' own.
alter table public.calendar_events add column calendar text;
update public.calendar_events set calendar = case when profile_id is null then 'schedule' else 'invites' end;
alter table public.calendar_events alter column calendar set not null;
alter table public.calendar_events add constraint calendar_events_calendar
  check (calendar in ('schedule', 'liminal', 'invites') and ((calendar = 'invites') = (profile_id is not null)));

drop index public.calendar_events_one_per_member;
create unique index calendar_events_one_per_calendar
  on public.calendar_events (session_id, calendar, coalesce(profile_id, '00000000-0000-0000-0000-000000000000'::uuid));
