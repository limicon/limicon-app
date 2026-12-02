-- Templates for Updates posts, which people who can post save and update while writing one
-- (docs/feature-updates.md → Templates). Like every table, RLS is enabled with no policies.
create table public.update_templates (
  id uuid primary key default gen_random_uuid(),
  -- Who made it. Besides admins, only they can update it. Null for the starting template, and
  -- once their account is gone, so only admins can.
  author_id uuid references public.profiles (id) on delete set null,
  -- What the list of templates calls it.
  name text not null check (char_length(name) between 1 and 80),
  -- What a post started from it begins with. The post's title can be left for later.
  title text not null default '' check (char_length(title) <= 200),
  body jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.update_templates enable row level security;

create unique index update_templates_name on public.update_templates (lower(name));

-- A placeholder until its layout is written.
insert into public.update_templates (name, title, body) values (
  'Newsletter',
  'Newsletter',
  '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "The Newsletter template is still to be written. Write this issue here for now.", "marks": [{"type": "italic"}]}]}]}'
);

-- Archived like the team's other tables: each update keeps the version it replaced, which admins
-- can bring back from the Archive. Deleting its author's account isn't a change to the template.
create trigger log_change_write after insert or update on public.update_templates
  for each row execute function public.log_change('updated_at', 'author_id');
create trigger log_change_delete before delete on public.update_templates
  for each row execute function public.log_change();

comment on column public.update_posts.template is
  'The update_templates id the post started from, or null for one written from scratch. Older posts may say ''newsletter''.';
