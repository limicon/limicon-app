-- A row in admin_task_reads now also means its person has opened the task, so the Tasks list can
-- mark the ones they haven't as new (docs/feature-admin-console.md → Tasks). Tasks opened before
-- 2026-12-28 count as seen by everyone with a role, so nobody's list starts out all new; their
-- comments stay as read or unread as they were.
insert into public.admin_task_reads (profile_id, task_id, seen_at)
select a.profile_id, t.id, '-infinity'
from (select distinct profile_id from public.admin_permissions) a
cross join public.admin_tasks t
where t.opened_at < '2026-12-28T00:00:00Z'
on conflict (profile_id, task_id) do nothing;
