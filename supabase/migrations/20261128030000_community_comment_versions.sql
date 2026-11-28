-- Earlier versions of edited Community comments (docs/feature-community.md → Edits), so members can
-- see what a comment said before and when. Saving an edit stores the text it replaces, with the
-- time that text was written: the comment's created_at, or its previous edited_at. Like every
-- table, RLS is enabled with no policies.
create table public.community_comment_versions (
  id bigint generated always as identity primary key,
  comment_id uuid not null references public.community_comments (id) on delete cascade,
  body text not null,
  mentions jsonb not null default '[]',
  written_at timestamptz not null
);

alter table public.community_comment_versions enable row level security;

create index community_comment_versions_by_comment on public.community_comment_versions (comment_id, written_at);
