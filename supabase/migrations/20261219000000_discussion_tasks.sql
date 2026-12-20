-- The post or comment in Discussions a task was made from (docs/feature-admin-console.md →
-- Discussions). The task outlives it.
alter table public.admin_tasks
  add column discussion_post_id uuid references public.discussion_posts (id) on delete set null,
  add column discussion_comment_id uuid references public.discussion_comments (id) on delete set null;

create index admin_tasks_discussion on public.admin_tasks (discussion_post_id) where discussion_post_id is not null;
create index admin_tasks_discussion_comment on public.admin_tasks (discussion_comment_id) where discussion_comment_id is not null;
