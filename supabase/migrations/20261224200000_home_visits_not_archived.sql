-- Opening Members home notes the time on the member's profile. That isn't a change anyone made, so
-- the archive (docs/feature-admin-console.md → The archive) skips it, like the other columns named here.
-- Otherwise each visit would keep a copy of the whole profile for good.
drop trigger log_change_write on public.profiles;
create trigger log_change_write after insert or update on public.profiles
  for each row execute function public.log_change('updated_at', 'schedule_layout', 'time_zone', 'home_seen_at', 'previous_visit_at');
