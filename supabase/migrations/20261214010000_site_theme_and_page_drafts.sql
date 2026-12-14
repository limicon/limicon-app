-- The site's theme (app/lib/site-theme.ts): one row, its colors, fonts and button corners, which
-- admins with the `website` privilege pick in the page editor. Like every table, RLS is enabled
-- with no policies; server code reads and writes it through Hyperdrive.
create table public.site_theme (
  id boolean primary key default true check (id),
  theme jsonb not null default '{}' check (jsonb_typeof(theme) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.site_theme enable row level security;

insert into public.site_theme (id) values (true);

-- Archived like the team's other tables, so admins can see who changed the theme and what it was.
create trigger log_change_write after insert or update on public.site_theme
  for each row execute function public.log_change('updated_at', 'updated_by');

-- What an editor has changed on a page and not yet published, saved as they work, so nothing is
-- lost when a tab closes. Kept apart from site_pages so each autosave isn't an Archive entry: the
-- Archive records the page when it's published. One draft per page, shared by its editors.
create table public.site_page_drafts (
  page_id bigint primary key references public.site_pages (id) on delete cascade,
  -- The editor's whole state: {"meta": {...}, "sections": [...]}, cleaned on save.
  draft jsonb not null check (jsonb_typeof(draft) = 'object'),
  saved_by uuid references public.profiles (id) on delete set null,
  saved_at timestamptz not null default now()
);

alter table public.site_page_drafts enable row level security;
