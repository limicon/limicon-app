-- When a task's comment was last changed by its writer, shown as "edited" beside its date
-- (docs/feature-admin-console.md → Tasks). Null for one never changed.
alter table public.admin_task_comments add column edited_at timestamptz;
