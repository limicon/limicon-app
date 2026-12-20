-- What each person with a role wants to be emailed about from the console, and when
-- (docs/feature-admin-console.md → Settings). No row means nothing. Like every table, RLS is
-- enabled with no policies.
create table public.admin_email_settings (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  -- False: an email each time one of `alerts` happens. True: instead, everything that needs them,
  -- together, at each of `times`.
  scheduled boolean not null default false,
  -- Keys of ADMIN_ALERTS in app/lib/admin-alerts.ts.
  alerts text[] not null default '{}',
  -- Minutes after midnight, in their time zone.
  times smallint[] not null default '{}' check (cardinality(times) <= 10 and 0 <= all (times) and 1440 > all (times)),
  -- Their browser's zone when they saved, for anyone who hasn't picked one on their profile.
  time_zone text not null,
  -- The scheduled update before last_update_at, so each one lists the tags since the one before.
  previous_update_at timestamptz,
  -- When they last had, or were due, a scheduled update; saving moves it on, so a time already
  -- past today waits for tomorrow.
  last_update_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not scheduled or cardinality(times) > 0)
);

alter table public.admin_email_settings enable row level security;

-- What an alert is about, beside the outbox's other references. Deleting that thing drops the email.
alter table public.email_outbox
  add column alert text,
  add column task_id uuid references public.admin_tasks (id) on delete cascade,
  add column task_comment_id uuid references public.admin_task_comments (id) on delete cascade,
  add column inbox_thread_id uuid references public.inbox_threads (id) on delete cascade,
  add column report_id uuid references public.community_reports (id) on delete cascade;

-- A bought ticket also tells everyone who sees orders and asked to hear.
create or replace function public.queue_ticket_email() returns trigger
language plpgsql as $$
begin
  if new.status in ('paid', 'comp') and (tg_op = 'INSERT' or old.status not in ('paid', 'comp')) and not new.imported then
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe)
    values (case new.status when 'comp' then 'comp_ticket' else 'ticket_confirmation' end, new.profile_id, new.id, 'ticket:' || new.id)
    on conflict (dedupe) do nothing;
    if new.status = 'paid' then
      insert into public.email_outbox (automation, alert, profile_id, about_profile_id, ticket_id, dedupe)
      select 'admin_alert', 'ticket_sold', s.profile_id, new.profile_id, new.id, 'ticket_sold:' || new.id || ':' || s.profile_id
      from public.admin_email_settings s
      where not s.scheduled and 'ticket_sold' = any (s.alerts) and s.profile_id <> new.profile_id
        and exists (
          select 1 from public.admin_permissions a join public.admin_roles r on r.key = a.permission
          where a.profile_id = s.profile_id and (r.key = 'full' or 'orders' = any (r.privileges))
        )
      on conflict (dedupe) do nothing;
    end if;
  end if;
  return null;
end;
$$;
