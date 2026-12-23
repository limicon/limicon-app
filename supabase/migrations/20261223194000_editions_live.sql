-- Limicon Events (docs/feature-admin-console.md → Limicon Events): admins create next year's event
-- while this year's is still running. The latest event that's live is the current one, which the
-- site, registration and the Members area use. A new event waits, not live, until an admin makes it
-- so, so creating it closes nobody's Members area.
alter table public.editions add column live boolean not null default true;

create or replace function public.record_analytics_events(events jsonb) returns void
language sql
set search_path = ''
as $$
  insert into public.analytics_events (edition_id, profile_id, signed_in, name, route, session_id, props)
  select e.id, case when p.count_visits and not coalesce(v.anonymous, false) then p.id end, v.profile_id is not null,
         v.name, v.route, s.id, coalesce(v.props, '{}')
  from jsonb_to_recordset(events) as v (name text, profile_id uuid, anonymous boolean, route text, session_id uuid, props jsonb)
  cross join (select id, analytics_on from public.editions where live order by year desc limit 1) e
  left join public.profiles p on p.id = v.profile_id
  left join public.sessions s on s.id = v.session_id and s.edition_id = e.id
  where e.analytics_on and p.deactivated_at is null
$$;
