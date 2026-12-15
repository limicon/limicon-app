-- Who came to each session (docs/feature-sessions.md → Attendance). Members join online sessions
-- through the app's Join link, which records them here before sending them on to the meeting;
-- hosts tick off anyone the link missed. A "Session participants only" recording opens for the
-- people here, not for everyone who RSVPed (docs/feature-content.md). `marked_by` is the host
-- who ticked them off, null when they joined through the link. Like every table, RLS is enabled
-- with no policies.
create table public.session_attendance (
  session_id uuid not null references public.sessions (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  marked_by uuid references public.profiles (id) on delete set null,
  primary key (session_id, profile_id)
);

alter table public.session_attendance enable row level security;

-- The Content page's check, per viewer.
create index session_attendance_by_profile on public.session_attendance (profile_id);

-- Like RSVPs, rows go with their session: only deletes are logged, so a restored session brings
-- them back, and a host unticking someone shows in the Archive.
create trigger log_change_delete before delete on public.session_attendance
  for each row execute function public.log_change();

-- Sessions that had already started went by RSVPs, and had no Join link to record anyone.
insert into public.session_attendance (session_id, profile_id, joined_at)
select r.session_id, r.profile_id, s.starts_at
from public.session_rsvps r join public.sessions s on s.id = r.session_id
where r.status = 'registered' and s.starts_at <= now()
on conflict do nothing;

-- Members' invites carry the Join link in place of the meeting's own address.
insert into public.calendar_sync_queue (session_id)
select id from public.sessions where published and ends_at > now()
on conflict do nothing;
