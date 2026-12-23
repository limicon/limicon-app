-- Which of a task's comments each person has seen (docs/feature-admin-console.md → Tasks), for the
-- unread number on their list. Like every table, RLS is enabled with no policies.
create table public.admin_task_reads (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  task_id uuid not null references public.admin_tasks (id) on delete cascade,
  -- The newest comment there was when they last opened the task.
  seen_at timestamptz not null,
  primary key (profile_id, task_id)
);

create index on public.admin_task_reads (task_id);

alter table public.admin_task_reads enable row level security;

-- Comments from before the numbers existed count as seen, so nobody's list starts out full of them.
insert into public.admin_task_reads (profile_id, task_id, seen_at)
select a.profile_id, c.task_id, max(c.created_at)
from (select distinct profile_id from public.admin_permissions) a
cross join public.admin_task_comments c
group by a.profile_id, c.task_id;
