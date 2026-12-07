-- Forms admins make from scratch with Add New Form on the console's Forms page
-- (docs/feature-admin-console.md → Forms), and members' answers to them. A form is built only
-- from the question kinds of the Forms editor (app/lib/form-builder.ts), all in its one slot,
-- `main`. Like every table, RLS is enabled with no policies.
create table public.custom_forms (
  id uuid primary key default gen_random_uuid(),
  -- The end of its Members address, /members/forms/<slug>.
  slug text not null unique check (slug ~ '^[a-z][a-z0-9-]{0,39}$'),
  title text not null check (char_length(title) between 1 and 120),
  -- Text under the title.
  intro text not null default '' check (char_length(intro) <= 2000),
  -- {"hidden": [], "slots": {"main": {...}}}, checked by the app before saving.
  additions jsonb not null default '{}' check (jsonb_typeof(additions) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.custom_forms enable row level security;

create trigger log_change_write after insert or update on public.custom_forms
  for each row execute function public.log_change('updated_at', 'updated_by');
create trigger log_change_delete before delete on public.custom_forms
  for each row execute function public.log_change();

-- One row per time a member sends a form. Each answer keeps the question and choice wording as it
-- was, so it still reads right after the form changes: [{"id", "question", "value", "answer"}].
-- A form with answers can't be deleted, so answers are never lost with it.
create table public.custom_form_responses (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null references public.custom_forms (id) on delete restrict,
  profile_id uuid references public.profiles (id) on delete set null,
  answers jsonb not null default '[]' check (jsonb_typeof(answers) = 'array'),
  created_at timestamptz not null default now()
);

create index custom_form_responses_form on public.custom_form_responses (form_id, created_at desc);

alter table public.custom_form_responses enable row level security;
