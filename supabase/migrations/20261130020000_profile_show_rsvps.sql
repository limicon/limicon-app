-- Whether a member's profile lists the sessions they've RSVPed to (docs/feature-profiles.md). Off
-- unless they turn it on.
alter table public.profiles
  add column show_rsvps boolean not null default false;
