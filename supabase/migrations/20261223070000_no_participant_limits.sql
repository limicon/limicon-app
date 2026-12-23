-- Sessions have no limit on places, so an RSVP is always a place and there is no waitlist.

-- Runs before the RSVPs below change, so moving them isn't recorded as promotions.
drop trigger record_rsvp_promotion on public.session_rsvps;
drop function public.record_rsvp_promotion();

-- Someone still waiting when a session ended never had a place, and one gained now would open a
-- participants-only recording to them. Anyone waiting for a session still to come gets a place.
delete from public.session_rsvps r using public.sessions s
where s.id = r.session_id and r.status = 'waitlisted' and s.ends_at <= now();
update public.session_rsvps set status = 'registered' where status = 'waitlisted';
-- Restoring a deleted session from the Archive puts its RSVPs back as logged, all in one go, so one
-- the check below refuses would stop the session coming back.
update public.change_log set old_row = jsonb_set(old_row, '{status}', '"registered"')
where table_name = 'session_rsvps' and old_row->>'status' = 'waitlisted';

drop index public.session_rsvps_waitlist;
alter table public.session_rsvps drop constraint session_rsvps_status_check;
alter table public.session_rsvps add constraint session_rsvps_status_check check (status = 'registered');

alter table public.sessions drop column max_participants, drop column waitlist_enabled;
