-- Drafts of Session Host Feedback and Session Harvests (docs/feature-sessions.md → Feedback after
-- a session). A draft may be half-finished, so its answers are JSON, apart from the checks on
-- submitted forms. Only its author reads it: it has no log_change triggers, so unsubmitted answers
-- never reach the admins' archive. Submitting the form deletes it. Like every table, RLS is
-- enabled with no policies.
create table public.feedback_drafts (
  kind text not null check (kind in ('host', 'harvest')),
  session_id uuid not null references public.sessions (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (profile_id, kind, session_id)
);

alter table public.feedback_drafts enable row level security;

create index feedback_drafts_by_session on public.feedback_drafts (session_id);

-- Host feedback can carry a voice note, as harvests do.
alter table public.host_feedback
  add column voice_note_key text check (voice_note_key ~ '^voice/[0-9a-f-]{36}\.(webm|m4a|ogg|mp3|wav)$');
