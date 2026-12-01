-- Formatted Community posts and comments, and colored backgrounds behind short posts
-- (docs/feature-community.md → Posts). `body` stays the plain text, for search, mentions,
-- notifications, reports and the archive. `body_doc` is the same text as a cleaned TipTap
-- document, only when it has formatting.
alter table public.community_posts
  add column body_doc jsonb,
  -- One of POST_BACKGROUNDS in app/lib/post-backgrounds.ts.
  add column background text;

alter table public.community_comments add column body_doc jsonb;
alter table public.community_comment_versions add column body_doc jsonb;
