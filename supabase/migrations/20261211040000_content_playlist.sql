-- The Content page's playlist (docs/feature-content.md): newest additions first, and each
-- member's place in each recording, like YouTube. Recording files carry their own "addedAt" in
-- session_content.recording_files; a recording link's is here. Earlier rows count from when they
-- were submitted.
alter table public.session_content add column recording_link_added_at timestamptz;
update public.session_content set recording_link_added_at = submitted_at where recording_link is not null;

-- How far each member got in each recording file. Only its member reads it. Not archived: it's a
-- bookmark, rewritten every few seconds while a recording plays. Like every table, RLS is enabled
-- with no policies.
create table public.content_progress (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  content_key text not null check (content_key ~ '^content/[0-9a-f-]{36}\.[a-z0-9]{2,4}$'),
  position_seconds real not null check (position_seconds >= 0),
  duration_seconds real check (duration_seconds > 0),
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (profile_id, content_key)
);

alter table public.content_progress enable row level security;
