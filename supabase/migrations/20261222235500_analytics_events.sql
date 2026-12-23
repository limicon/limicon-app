-- What members and visitors did that no other table keeps (docs/feature-analytics.md). Neither table
-- gets a log_change trigger: archiving events would store them twice and defeat their deletion.

-- Nothing is recorded for an edition until an admin turns this on.
alter table public.editions
  add column analytics_on boolean not null default false;

-- "Count my visits in Limicon's statistics" in Settings. Off, a member's events don't say whose they are.
alter table public.profiles
  add column count_visits boolean not null default true;

create table public.analytics_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  edition_id bigint not null references public.editions (id) on delete cascade,
  -- Null for visitors and members who opted out. Deleting an account deletes its events.
  profile_id uuid references public.profiles (id) on delete cascade,
  -- Tells a visitor from a member whose events carry no profile_id.
  signed_in boolean not null,
  name text not null check (name ~ '^[a-z][a-z_]{0,39}$'),
  -- The route's pattern, such as /members/schedule/:sessionId, never the address itself.
  route text check (char_length(route) <= 100),
  -- The session a page view or RSVP refusal was about.
  session_id uuid references public.sessions (id) on delete set null,
  -- Small facts the catalogue (app/lib/analytics.ts) names for this event.
  props jsonb not null default '{}' check (pg_column_size(props) <= 2000)
);

alter table public.analytics_events enable row level security;

create index analytics_events_by_name on public.analytics_events (edition_id, name, at);
create index analytics_events_by_profile on public.analytics_events (profile_id, at) where profile_id is not null;
create index analytics_events_by_session on public.analytics_events (session_id, name) where session_id is not null;

-- Totals kept after raw events are deleted. No identities.
create table public.analytics_totals (
  edition_id bigint not null references public.editions (id) on delete cascade,
  period text not null check (period in ('day', 'week', 'edition')),
  -- The period's first day in America/Toronto; the edition's year's first day for 'edition'.
  starts_on date not null,
  name text not null,
  -- '' when the total covers every route or group.
  route text not null default '',
  -- Such as 'view:dreamy:phone' (app/lib/analytics-totals.server.ts).
  dimension text not null default '',
  -- People holding any admin role, counted apart.
  team boolean not null default false,
  events integer not null,
  -- Distinct people in this period. Never add these across periods.
  people integer not null,
  primary key (edition_id, period, starts_on, name, route, dimension, team)
);

alter table public.analytics_totals enable row level security;

-- The one way events are written, so the switch, the opt-out and deactivated accounts are checked in
-- one place. `profile_id` is who did it; `anonymous` keeps that out of the row.
create function public.record_analytics_events(events jsonb) returns void
language sql
set search_path = ''
as $$
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, session_id, props)
  select e.id, case when p.count_visits and not coalesce(v.anonymous, false) then p.id end, v.profile_id is not null,
         v.name, v.route, s.id, coalesce(v.props, '{}')
  from jsonb_to_recordset(events) as v (name text, profile_id uuid, anonymous boolean, route text, session_id uuid, props jsonb)
  cross join (select id, analytics_on from public.editions order by year desc limit 1) e
  left join public.profiles p on p.id = v.profile_id
  left join public.sessions s on s.id = v.session_id and s.edition_id = e.id
  where e.analytics_on and p.deactivated_at is null
$$;

revoke execute on function public.record_analytics_events(jsonb) from public, anon, authenticated;

-- A waitlisted member gets a place in several ways (a cancellation, a new co-host's RSVP going), and
-- the row keeps no time for it. The event is theirs, not the person's who made room.
create function public.record_rsvp_promotion() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform public.record_analytics_events(jsonb_build_array(jsonb_build_object(
    'name', 'rsvp_promoted', 'profile_id', new.profile_id, 'session_id', new.session_id
  )));
  return null;
exception when others then
  -- Statistics never stop someone getting their place.
  raise warning 'Recording an RSVP promotion failed: %', sqlerrm;
  return null;
end;
$$;

revoke execute on function public.record_rsvp_promotion() from public, anon, authenticated;

create trigger record_rsvp_promotion after update of status on public.session_rsvps
  for each row when (old.status = 'waitlisted' and new.status = 'registered')
  execute function public.record_rsvp_promotion();
