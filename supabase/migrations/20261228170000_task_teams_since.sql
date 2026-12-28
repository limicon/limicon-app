-- When a team was last added to a task that already existed, so a scheduled update can tell its
-- people the task is new to them (docs/feature-admin-console.md → Settings). Null when the task has
-- had its teams since it was opened.
alter table public.admin_tasks add column teams_since timestamptz;
