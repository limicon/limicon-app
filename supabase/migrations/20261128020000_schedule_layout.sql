-- The schedule layout each member last picked (CAL-1): the Members schedule opens on it, and the
-- admin Overview counts how many members use each. Null until they pick one.
alter table public.profiles
  add column schedule_layout text
  constraint profiles_schedule_layout_valid check (schedule_layout in ('list', '3day', 'month'));
