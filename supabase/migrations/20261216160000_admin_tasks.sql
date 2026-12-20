-- The console's Tasks list (docs/feature-admin-console.md → Tasks): each person with a role sees
-- the tasks they're responsible for, and Admins can see all of them. Flagging an email in the team
-- inbox makes it a task.

create table public.admin_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  -- The inbox thread a flagged email's task stands for; null for a task someone added. The task
  -- stays when the thread is erased, so its record does.
  thread_id uuid unique references public.inbox_threads (id) on delete set null,
  -- When the email came in, or when the task was added. clock_timestamp, not now(), so tasks
  -- added together keep their order.
  opened_at timestamptz not null default clock_timestamp(),
  due_on date,
  -- Open tasks are Open or In progress; a completed one has completed_at.
  in_progress boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references public.profiles (id) on delete set null
);

create index admin_tasks_open on public.admin_tasks (opened_at) where completed_at is null;

alter table public.admin_tasks enable row level security;

-- Who is responsible for each task. Everyone listed sees it in their own list.
create table public.admin_task_people (
  task_id uuid not null references public.admin_tasks (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default clock_timestamp(),
  primary key (task_id, profile_id)
);

create index admin_task_people_profile on public.admin_task_people (profile_id);

alter table public.admin_task_people enable row level security;

create table public.admin_task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.admin_tasks (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  -- The people "@Name" in the body stands for, as [{ id, name }] (app/lib/mentions.ts).
  mentions jsonb not null default '[]',
  -- Written in the box that appears on completing the task.
  on_completing boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);

create index admin_task_comments_task on public.admin_task_comments (task_id, created_at);

alter table public.admin_task_comments enable row level security;

-- Who each comment tags, for their Tagged in comments list.
create table public.admin_task_comment_tags (
  comment_id uuid not null references public.admin_task_comments (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (comment_id, profile_id)
);

create index admin_task_comment_tags_profile on public.admin_task_comment_tags (profile_id);

alter table public.admin_task_comment_tags enable row level security;
