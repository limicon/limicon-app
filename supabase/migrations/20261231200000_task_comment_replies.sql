-- Replies to comments on tasks (docs/feature-admin-console.md → Tasks), one level deep as in
-- Discussions: a reply names the comment that starts its thread, and goes when that one is deleted.
alter table public.admin_task_comments
  add column parent_id uuid references public.admin_task_comments (id) on delete cascade;

create index admin_task_comments_parent on public.admin_task_comments (parent_id);
