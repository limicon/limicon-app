-- Phone alerts for Discussions (docs/feature-admin-console.md → Phone alerts): each phone or
-- computer someone turned them on for, and the alerts waiting to go to them. Like every table, RLS
-- is enabled with no policies.
create table public.phone_alert_devices (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- The Supabase session that turned them on: signing out there ends it, and the alerts with it.
  session_id uuid not null,
  -- Where the browser's own push service takes messages for it, and the keys that encrypt them.
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 2000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);

create index phone_alert_devices_profile on public.phone_alert_devices (profile_id);

-- A row is deleted once it's sent, or no longer wanted.
create table public.phone_alerts (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.phone_alert_devices (id) on delete cascade,
  post_id uuid not null references public.discussion_posts (id) on delete cascade,
  comment_id uuid references public.discussion_comments (id) on delete cascade,
  reason text not null check (reason in ('tagged', 'answered', 'any')),
  created_at timestamptz not null default now(),
  send_after timestamptz not null default now(),
  attempts smallint not null default 0,
  claimed_until timestamptz,
  unique nulls not distinct (device_id, post_id, comment_id)
);

create index phone_alerts_due on public.phone_alerts (send_after);

alter table public.phone_alert_devices enable row level security;
alter table public.phone_alerts enable row level security;
