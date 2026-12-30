-- Phone notifications for everyone (docs/feature-phone-app.md): what each person wants on their
-- phone, beside what they want by email, and phone alerts about anything rather than only Discussions.

-- What members hear of on the devices they turned notifications on for. All of it to begin with,
-- since turning a device on is the choice to hear.
alter table public.profiles
  add column phone_notify text[] not null default '{update_post,mention,reply,comment,everyone}'
    check (phone_notify <@ array['update_post', 'mention', 'reply', 'comment', 'everyone']);

-- The same for the console: keys of ADMIN_ALERTS in app/lib/admin-alerts.ts. Someone with no row
-- hears of this default too (DEFAULT_PHONE_ALERTS there).
alter table public.admin_email_settings
  add column phone_alerts text[] not null default '{discussion_tagged,discussion_reply,discussion_any}';

-- An alert is about a member's notification, a new post on Updates, or one of ADMIN_ALERTS with
-- what it concerns. `dedupe` names the event, so a device hears of it once. The Worker live before
-- this one still fills in `reason` and leaves `dedupe` empty.
alter table public.phone_alerts
  alter column post_id drop not null,
  alter column reason drop not null,
  drop constraint phone_alerts_device_id_post_id_comment_id_key,
  add column alert text,
  add column dedupe text,
  add column about_profile_id uuid references public.profiles (id) on delete cascade,
  add column notification_id bigint references public.notifications (id) on delete cascade,
  add column update_post_id uuid references public.update_posts (id) on delete cascade,
  add column task_id uuid references public.admin_tasks (id) on delete cascade,
  add column task_comment_id uuid references public.admin_task_comments (id) on delete cascade,
  add column inbox_thread_id uuid references public.inbox_threads (id) on delete cascade,
  add column report_id uuid references public.community_reports (id) on delete cascade,
  add column incident_id uuid references public.incident_reports (id) on delete cascade,
  add column session_id uuid references public.sessions (id) on delete cascade,
  add column ticket_id bigint references public.tickets (id) on delete cascade,
  -- Set instead of deleting the row for an alert the cron would otherwise find again the same day.
  add column done_at timestamptz,
  add constraint phone_alerts_once unique (device_id, dedupe);

-- A member's notification goes to their devices at once, and by email ten minutes later if they
-- haven't read it. The lock skips a device being turned off at that moment, which would otherwise
-- fail the post that notifies them.
create or replace function public.queue_notification_email() returns trigger
language plpgsql as $$
begin
  if new.kind in ('mention', 'everyone', 'comment', 'reply') then
    insert into public.email_outbox (automation, profile_id, notification_id, dedupe, send_after)
    values (
      case new.kind when 'comment' then 'notify_comment' when 'reply' then 'notify_reply' else 'notify_mention' end,
      new.recipient_id, new.id, 'notification:' || new.id, now() + interval '10 minutes'
    )
    on conflict (dedupe) do nothing;
    insert into public.phone_alerts (device_id, notification_id, dedupe)
    select d.id, new.id, 'notification:' || new.id
    from public.phone_alert_devices d join public.profiles p on p.id = d.profile_id
    where d.profile_id = new.recipient_id and new.kind = any (p.phone_notify)
    for key share of d
    on conflict (device_id, dedupe) do nothing;
  end if;
  return null;
end;
$$;

-- A bought ticket also alerts the phones of everyone who sees orders and asked for that.
create or replace function public.queue_ticket_email() returns trigger
language plpgsql as $$
begin
  if new.status in ('paid', 'comp') and (tg_op = 'INSERT' or old.status not in ('paid', 'comp')) and not new.imported then
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe)
    values (case new.status when 'comp' then 'comp_ticket' else 'ticket_confirmation' end, new.profile_id, new.id, 'ticket:' || new.id)
    on conflict (dedupe) do nothing;
    if new.status = 'paid' then
      insert into public.email_outbox (automation, alert, profile_id, about_profile_id, ticket_id, dedupe)
      select 'admin_alert', 'ticket_sold', p.id, new.profile_id, new.id, 'ticket_sold:' || new.id || ':' || p.id
      from public.admin_email_settings s
      join public.profiles p on p.id = s.profile_id
      where not s.scheduled and 'ticket_sold' = any (s.alerts) and p.id <> new.profile_id
        and exists (
          select 1 from public.admin_permissions a join public.admin_roles r on r.key = a.permission
          where a.profile_id = p.id and (r.key = 'full' or 'orders' = any (r.privileges))
        )
      for key share of p
      on conflict (dedupe) do nothing;
      insert into public.phone_alerts (device_id, alert, about_profile_id, ticket_id, dedupe)
      select d.id, 'ticket_sold', new.profile_id, new.id, 'ticket_sold:' || new.id
      from public.admin_email_settings s
      join public.phone_alert_devices d on d.profile_id = s.profile_id
      where 'ticket_sold' = any (s.phone_alerts) and s.profile_id <> new.profile_id
        and exists (
          select 1 from public.admin_permissions a join public.admin_roles r on r.key = a.permission
          where a.profile_id = s.profile_id and (r.key = 'full' or 'orders' = any (r.privileges))
        )
      for key share of d
      on conflict (device_id, dedupe) do nothing;
    end if;
  end if;
  return null;
end;
$$;
