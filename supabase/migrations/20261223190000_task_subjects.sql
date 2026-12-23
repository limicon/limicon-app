-- The subject chosen for a task on its form (docs/feature-admin-console.md → Tasks), which colors
-- its row; null for none. A flagged email's task goes by its thread's topic instead.
alter table public.admin_tasks
  add column topic text
  constraint admin_tasks_topic check (topic ~ '^[a-z_]{1,40}$');
