-- Year-round sessions (docs/feature-liminal-calendar.md, LIM-1 to LIM-4). A session whose host
-- ticks "This event will continue beyond Limicon" also belongs on Liminal Calendar.
alter table public.sessions add column year_round boolean not null default false;

-- Someone's role on Liminal Calendar: null for a member (any account), 'host' to create events,
-- 'manager' (the Liminal Calendar Manager) to move people between member and host, and host too.
-- Kept apart from admin_permissions, since holding any admin role opens Limicon's Members area
-- (app/lib/membership.ts). Hosting a published Limicon session makes someone a host.
alter table public.profiles add column liminal_role text check (liminal_role in ('host', 'manager'));
