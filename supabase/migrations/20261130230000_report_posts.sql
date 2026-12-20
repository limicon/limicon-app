-- Members report Community posts as well as comments (docs/feature-community.md → Reports).
-- `body` and `written_at` are the reported post's or comment's.
alter table public.community_reports rename column comment_body to body;
alter table public.community_reports rename column comment_written_at to written_at;

alter table public.community_reports
  -- What was reported. A comment's report also names its post.
  add column kind text not null default 'comment' check (kind in ('comment', 'post')),
  -- A reported post's photo. Deleting a post leaves its photo in storage.
  add column image_key text;
alter table public.community_reports alter column kind drop default;

-- A member reports each version of a post once, as with comments.
create unique index community_reports_post_once on public.community_reports (post_id, reporter_id, written_at) where kind = 'post';
