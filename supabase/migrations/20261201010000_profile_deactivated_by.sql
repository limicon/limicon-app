-- Who deactivated an account: the member themselves, in Settings, or an admin, in the console
-- (docs/feature-admin-console.md → Access). Null for accounts deactivated before this column.
-- A deactivated account keeps all its data.
alter table public.profiles
  add column deactivated_by uuid references public.profiles (id) on delete set null;
