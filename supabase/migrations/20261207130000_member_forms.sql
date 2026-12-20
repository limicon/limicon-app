-- What admins change on the members' forms from the console's Forms pages
-- (docs/feature-admin-console.md → Forms): one row per form. `texts` holds only the wording that
-- differs from what ships with the app, and `additions` the questions and sections admins added
-- and the optional questions they hid (app/lib/form-wording.ts, app/lib/form-builder.ts). Like
-- every table, RLS is enabled with no policies.
create table public.member_forms (
  -- The form, such as 'incident'.
  id text primary key check (id in ('host-session', 'host-feedback', 'harvest', 'incident')),
  -- Text by key, such as {"intro": "…"}.
  texts jsonb not null default '{}' check (jsonb_typeof(texts) = 'object'),
  -- {"hidden": [...], "slots": {...}}, checked by the app before saving.
  additions jsonb not null default '{}' check (jsonb_typeof(additions) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.member_forms enable row level security;

-- Archived like the team's other tables, so admins can see who changed a form and bring back an
-- earlier version.
create trigger log_change_write after insert or update on public.member_forms
  for each row execute function public.log_change('updated_at', 'updated_by');
create trigger log_change_delete before delete on public.member_forms
  for each row execute function public.log_change();

-- Answers to the questions admins added, in the order the form asked them. Each holds the question
-- and choice wording as it was when answered, so it still reads right after the question changes
-- or goes: [{"id", "question", "value": [...], "answer": "…" or [...]}].
alter table public.sessions add column added_answers jsonb not null default '[]' check (jsonb_typeof(added_answers) = 'array');
alter table public.host_feedback add column added_answers jsonb not null default '[]' check (jsonb_typeof(added_answers) = 'array');
alter table public.session_harvests add column added_answers jsonb not null default '[]' check (jsonb_typeof(added_answers) = 'array');
alter table public.incident_reports add column added_answers jsonb not null default '[]' check (jsonb_typeof(added_answers) = 'array');
