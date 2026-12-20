-- Members' reports that a Community comment breaks the Code of Conduct, and how the Organizing
-- Team addressed each (docs/feature-community.md → Reports). It's a lasting record: names and the
-- comment are copied in, so it stays whole when the comment or an account is deleted. Like every
-- table, RLS is enabled with no policies.
create table public.community_reports (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid references public.community_comments (id) on delete set null,
  post_id uuid references public.community_posts (id) on delete set null,
  -- The comment as it read when reported, and when that text was written.
  comment_body text not null,
  comment_written_at timestamptz not null,
  -- What it said before any edits, newest first: [{"body": ..., "writtenAt": ...}].
  earlier_versions jsonb not null default '[]',
  -- Who the report is about: the comment's author.
  subject_id uuid references public.profiles (id) on delete set null,
  subject_name text not null,
  reporter_id uuid references public.profiles (id) on delete set null,
  reporter_name text not null,
  created_at timestamptz not null default now(),
  addressed_at timestamptz,
  addressed_by uuid references public.profiles (id) on delete set null,
  addressed_by_name text,
  how_addressed text,
  check (
    (addressed_at is null and addressed_by_name is null and how_addressed is null)
    or (addressed_at is not null and addressed_by_name is not null and how_addressed is not null)
  ),
  -- A member reports each version of a comment once.
  unique (comment_id, reporter_id, comment_written_at)
);

alter table public.community_reports enable row level security;

create index community_reports_latest on public.community_reports (created_at desc);

-- Archived like the team's other tables. Links cleared by deleting a comment or an account
-- aren't changes to the record, so they aren't logged.
create trigger log_change_write after insert or update on public.community_reports
  for each row execute function public.log_change('comment_id', 'post_id', 'subject_id', 'reporter_id', 'addressed_by');
create trigger log_change_delete before delete on public.community_reports
  for each row execute function public.log_change();

-- Admins are notified of each report. The notification points at the report alone, so it stays
-- when the comment is deleted.
alter table public.notifications
  add column report_id uuid references public.community_reports (id) on delete cascade,
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in ('mention', 'everyone', 'comment', 'reply', 'report'));
