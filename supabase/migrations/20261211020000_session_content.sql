-- Submit your session content: what each host and co-host shares after a session ends, shown to
-- members on the Content page (docs/feature-content.md). Files live in the media bucket under
-- content/ and are served only to members, never at the public /media/ address. Each file is
-- {"key", "name", "size"}, and a recording file also has its "role" (video, audio, transcript or
-- other); the app checks them before saving. Like every table, RLS is enabled with no policies.
create table public.session_content (
  session_id uuid not null references public.sessions (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Articles, notes, slides and other files: up to 10.
  files jsonb not null default '[]' check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 10),
  -- A link to the recording, such as Zoom's cloud recording.
  recording_link text check (recording_link ~ '^https?://' and char_length(recording_link) <= 2000),
  -- Recording files: up to 5, such as Zoom's video, audio and transcript.
  recording_files jsonb not null default '[]'
    check (jsonb_typeof(recording_files) = 'array' and jsonb_array_length(recording_files) <= 5),
  added_answers jsonb not null default '[]' check (jsonb_typeof(added_answers) = 'array'),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, profile_id)
);

alter table public.session_content enable row level security;

create index session_content_by_profile on public.session_content (profile_id);

-- The archive keeps what hosts replace or delete, as for the other forms after a session.
create trigger log_change_write after update on public.session_content
  for each row execute function public.log_change('updated_at');
create trigger log_change_delete before delete on public.session_content
  for each row execute function public.log_change();

-- Drafts of the new form, like the other two.
alter table public.feedback_drafts drop constraint feedback_drafts_kind_check;
alter table public.feedback_drafts add constraint feedback_drafts_kind_check check (kind in ('host', 'harvest', 'content'));

-- Admins reword and add to it in Admin → Forms.
alter table public.member_forms drop constraint member_forms_id_check;
alter table public.member_forms add constraint member_forms_id_check
  check (id in ('host-session', 'host-feedback', 'harvest', 'incident', 'session-content'));
