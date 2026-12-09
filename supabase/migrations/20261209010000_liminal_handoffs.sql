-- One-click sign-in from Limicon to Liminal Calendar (docs/feature-liminal-calendar.md, LIM-10a).
-- Each row is a one-time code, saved only as hashes: the code itself travels once in a redirect.
-- `state_hash` ties it to the browser that asked, so a code can't sign someone else in.
create table public.liminal_handoffs (
  code_hash text primary key,
  state_hash text not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index liminal_handoffs_expiry on public.liminal_handoffs (expires_at);

alter table public.liminal_handoffs enable row level security;
