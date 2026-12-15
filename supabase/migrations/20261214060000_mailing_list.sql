-- The mailing list (PRD PUB-3): addresses from the footer's Join the Mailing List box and ones
-- admins add. Postmark keeps no lists, so the app does. Newsletters go to ticket holders only, not
-- to this list (docs/config-postmark.md). Addresses are stored lowercased and trimmed, once each.
-- Like every table, RLS is enabled with no policies.
create table public.contacts (
  id bigint generated always as identity primary key,
  email text not null unique check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  name text check (char_length(name) between 1 and 100),
  -- How the address arrived: the sign-up box, an admin, or an import of older lists (MIG-1).
  source text not null check (source in ('signup', 'admin', 'import')),
  created_at timestamptz not null default now()
);

alter table public.contacts enable row level security;

-- The archive keeps addresses admins remove or change, so a removal can be undone. Sign-ups
-- themselves aren't archived: they come from anyone, and the list shows them.
create trigger log_change_write after update on public.contacts
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.contacts
  for each row execute function public.log_change();
