-- The admin console's Emails page (docs/feature-admin-console.md → Emails): campaigns to groups of
-- people, the automated emails' wording, and what Postmark reports back about each email sent:
-- deliveries, opens, clicks, bounces and unsubscribes. Like every table, RLS is enabled with no
-- policies.

-- Templates a campaign starts from, saved and updated while writing one, like Updates templates.
create table public.campaign_templates (
  id uuid primary key default gen_random_uuid(),
  -- Who made it. Besides admins, only they can update it.
  author_id uuid references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  subject text not null default '' check (char_length(subject) <= 200),
  body jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.campaign_templates enable row level security;

create unique index campaign_templates_name on public.campaign_templates (lower(name));

create trigger log_change_write after insert or update on public.campaign_templates
  for each row execute function public.log_change('updated_at', 'author_id');
create trigger log_change_delete before delete on public.campaign_templates
  for each row execute function public.log_change();

-- One email sent to a group of people. Its wording is kept as sent.
create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  -- Which group it went to (app/lib/campaigns.ts), and the group's name as it was then.
  audience text not null,
  audience_label text not null,
  template_id uuid references public.campaign_templates (id) on delete set null,
  subject text not null check (char_length(subject) between 1 and 200),
  body jsonb not null,
  sent_by uuid references public.profiles (id) on delete set null,
  -- How many addresses it went to, and how many Postmark refused.
  recipients integer not null default 0,
  failed integer not null default 0,
  sent_at timestamptz not null default now()
);

alter table public.email_campaigns enable row level security;

create index email_campaigns_sent on public.email_campaigns (sent_at desc);

-- The automated emails' wording as admins edited it. An automation with no row here uses the
-- wording the app was built with (app/lib/automations.ts).
create table public.email_automation_texts (
  -- The automation's key in app/lib/automations.ts, which `id` names for the Archive.
  id text primary key,
  subject text not null check (char_length(subject) between 1 and 200),
  body jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.email_automation_texts enable row level security;

create trigger log_change_write after insert or update on public.email_automation_texts
  for each row execute function public.log_change('updated_at', 'updated_by');
create trigger log_change_delete before delete on public.email_automation_texts
  for each row execute function public.log_change();

-- Every email a campaign or automation sends, one row per recipient, matched to Postmark's
-- reports by its MessageID.
create table public.email_sends (
  id bigint generated always as identity primary key,
  message_id text unique,
  campaign_id uuid references public.email_campaigns (id) on delete cascade,
  automation text,
  email text not null,
  profile_id uuid references public.profiles (id) on delete set null,
  -- Postmark's reason when it refused the message; such a send has no message_id.
  error text,
  sent_at timestamptz not null default now(),
  constraint email_sends_from_something check ((campaign_id is null) <> (automation is null))
);

alter table public.email_sends enable row level security;

create index email_sends_campaign on public.email_sends (campaign_id) where campaign_id is not null;
create index email_sends_automation on public.email_sends (automation, sent_at desc) where automation is not null;

-- What Postmark reports about a sent email. Postmark retries a webhook it didn't get through, so
-- the same report can arrive twice: the unique index keeps one.
create table public.email_events (
  id bigint generated always as identity primary key,
  send_id bigint not null references public.email_sends (id) on delete cascade,
  kind text not null check (kind in ('delivery', 'open', 'click', 'bounce', 'spam', 'unsubscribe')),
  -- The address clicked, for a click.
  link text,
  at timestamptz not null
);

alter table public.email_events enable row level security;

create unique index email_events_once on public.email_events (send_id, kind, coalesce(link, ''), at);
create index email_events_by_send on public.email_events (send_id, kind);

-- Addresses that unsubscribed from campaigns, or that Postmark stopped sending campaigns to after a
-- spam complaint or hard bounce. Campaigns leave them out. Resubscribing removes the row; the
-- unsubscribe stays counted in email_events.
create table public.email_unsubscribes (
  email text primary key check (email = lower(btrim(email))),
  reason text not null check (reason in ('unsubscribe', 'spam', 'bounce')),
  campaign_id uuid references public.email_campaigns (id) on delete set null,
  at timestamptz not null default now()
);

alter table public.email_unsubscribes enable row level security;

-- A starting template, to show how templates work.
insert into public.campaign_templates (name, subject, body) values (
  'Newsletter',
  'Limicon news',
  '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hi {first name},"}]}, {"type": "paragraph", "content": [{"type": "text", "text": "Write this issue''s news here.", "marks": [{"type": "italic"}]}]}, {"type": "paragraph", "content": [{"type": "text", "text": "The Limicon Organizing Team"}]}]}'
);
