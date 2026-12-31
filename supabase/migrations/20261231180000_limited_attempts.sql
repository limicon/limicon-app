-- What anyone may do only so often: ask for a sign-in email, try its code, send the contact form and
-- join the mailing list (docs/strategy-security.md → How access works, app/lib/attempt-limits.server.ts).
-- The email address and network are kept only as hashes, for a day. RLS is enabled with no policies,
-- like every table.
create table public.limited_attempts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('sign-in-email', 'sign-in-code', 'contact', 'mailing-list')),
  address_hash text not null,
  -- Null when the request doesn't say where it's from, as on a developer's computer.
  network_hash text,
  at timestamptz not null default now()
);

create index limited_attempts_by_address on public.limited_attempts (kind, address_hash, at);
create index limited_attempts_by_network on public.limited_attempts (kind, network_hash, at) where network_hash is not null;
create index limited_attempts_by_time on public.limited_attempts (at);

alter table public.limited_attempts enable row level security;
