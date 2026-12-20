-- Automated emails waiting to be sent (docs/feature-admin-console.md → Automations). Something
-- happening, such as a ticket being issued, queues one row per email; the every-minute cron sends
-- what is due, filling in its wording from the database as it is then, and deletes the row.
-- `email_sends` keeps the record of what went. Like every table, RLS is enabled with no policies.
create table public.email_outbox (
  id bigint generated always as identity primary key,
  -- The automation's key in app/lib/automations.ts.
  automation text not null,
  -- Who it goes to. Null for emails to team@limicon.org.
  profile_id uuid references public.profiles (id) on delete cascade,
  -- What it is about, for filling in its fields. Deleting that thing drops the email.
  ticket_id bigint references public.tickets (id) on delete cascade,
  notification_id bigint references public.notifications (id) on delete cascade,
  update_post_id uuid references public.update_posts (id) on delete cascade,
  session_id uuid references public.sessions (id) on delete cascade,
  incident_id uuid references public.incident_reports (id) on delete cascade,
  -- Who it is about, for an email to the team, such as the host asking for support.
  about_profile_id uuid references public.profiles (id) on delete cascade,
  -- An Updates post sent to every member regardless of their Settings, through the Account and
  -- sessions stream rather than its own.
  to_everyone boolean not null default false,
  -- Queuing the same email twice keeps the first, so a repeated event sends once.
  dedupe text not null unique,
  send_after timestamptz not null default now(),
  -- A send run holds the row until then, so two runs don't send it twice.
  claimed_until timestamptz,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);

alter table public.email_outbox enable row level security;

create index email_outbox_due on public.email_outbox (send_after);

-- A ticket becoming paid or comp queues its confirmation: Stripe's webhook, the member coming back
-- from Checkout, an admin's comp and a comp invitation redeemed at sign-in all end here.
create function public.queue_ticket_email() returns trigger
language plpgsql as $$
begin
  if new.status in ('paid', 'comp') and (tg_op = 'INSERT' or old.status not in ('paid', 'comp')) and not new.imported then
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe)
    values (case new.status when 'comp' then 'comp_ticket' else 'ticket_confirmation' end, new.profile_id, new.id, 'ticket:' || new.id)
    on conflict (dedupe) do nothing;
  end if;
  return null;
end;
$$;

create trigger tickets_queue_email
  after insert or update of status on public.tickets
  for each row execute function public.queue_ticket_email();

-- A notification a member may have asked to be emailed about. It waits ten minutes, and is skipped
-- if they've read it in the app by then or haven't chosen that kind in Settings.
create function public.queue_notification_email() returns trigger
language plpgsql as $$
begin
  if new.kind in ('mention', 'everyone', 'comment', 'reply') then
    insert into public.email_outbox (automation, profile_id, notification_id, dedupe, send_after)
    values (
      case new.kind when 'comment' then 'notify_comment' when 'reply' then 'notify_reply' else 'notify_mention' end,
      new.recipient_id, new.id, 'notification:' || new.id, now() + interval '10 minutes'
    )
    on conflict (dedupe) do nothing;
  end if;
  return null;
end;
$$;

create trigger notifications_queue_email
  after insert on public.notifications
  for each row execute function public.queue_notification_email();

-- Addresses Postmark stopped sending to, per stream, not only campaigns': the Users page flags them
-- and admins resubscribe them from there with their permission, or members from Settings.
-- Campaigns leave out only addresses stopped on Newsletters.
alter table public.email_unsubscribes
  add column stream text not null default 'newsletters'
    check (stream in ('newsletters', 'updates', 'notifications', 'account-and-sessions')),
  drop constraint email_unsubscribes_pkey,
  add primary key (email, stream);
