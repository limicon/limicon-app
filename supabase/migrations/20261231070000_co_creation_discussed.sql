-- An admin checks off each suggestion once it has been talked about at a co-creation meeting
-- (docs/feature-admin-console.md). The time stays when the admin's account is deleted.
alter table public.co_creation_submissions
  add column discussed_at timestamptz,
  add column discussed_by uuid references public.profiles (id) on delete set null;
