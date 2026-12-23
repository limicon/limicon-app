-- Teams responsible for a task (docs/feature-admin-console.md → Tasks). Whoever is on the team now
-- has the task on their list, so someone who joins later sees the earlier ones too.
alter table public.admin_tasks
  add column teams text[] not null default '{}'
  constraint admin_tasks_teams check (teams <@ array['organizing', 'tech']);
