-- Incident reports members send the Organizing Team, and how the team addressed each
-- (docs/feature-incident-reports.md). Like community_reports, which this follows, it's a lasting
-- record: names are copied in, so it stays whole when an account is deleted. Like every table,
-- RLS is enabled with no policies. The choices' keys are in app/lib/incidents.ts.
create table public.incident_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  reporter_name text not null,
  reporter_email text,
  contact_by text not null check (contact_by in ('email', 'phone', 'none')),
  phone text,
  -- When it happened, as the reporter knows it: the time is optional, and in their time zone.
  occurred_on date not null,
  occurred_time time,
  occurred_zone text not null,
  place text not null,
  place_other text,
  place_details text,
  types text[] not null,
  types_other text,
  affected text not null,
  affected_roles text[] not null,
  affected_names text,
  others_roles text[] not null,
  others_names text,
  witnesses text,
  description text not null,
  lead_up text,
  asked_to_stop text,
  action_taken text,
  evidence text,
  resolution_attempted text not null,
  resolved text not null,
  preferences text[] not null,
  comments text,
  created_at timestamptz not null default now(),
  addressed_at timestamptz,
  addressed_by uuid references public.profiles (id) on delete set null,
  addressed_by_name text,
  how_addressed text,
  check (contact_by <> 'phone' or phone is not null),
  check (
    (addressed_at is null and addressed_by_name is null and how_addressed is null)
    or (addressed_at is not null and addressed_by_name is not null and how_addressed is not null)
  )
);

alter table public.incident_reports enable row level security;

create index incident_reports_latest on public.incident_reports (created_at desc);

-- Archived like the team's other tables. Links cleared by deleting an account aren't changes to
-- the record, so they aren't logged.
create trigger log_change_write after insert or update on public.incident_reports
  for each row execute function public.log_change('reporter_id', 'addressed_by');
create trigger log_change_delete before delete on public.incident_reports
  for each row execute function public.log_change();

-- Admins are notified of each incident report.
alter table public.notifications
  add column incident_id uuid references public.incident_reports (id) on delete cascade,
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in ('mention', 'everyone', 'comment', 'reply', 'report', 'incident'));
