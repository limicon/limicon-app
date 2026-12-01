-- Coupon codes admins create in Settings and buyers enter when choosing a ticket (REG-5). Like
-- every table, RLS is enabled with no policies; server code reads and writes it through Hyperdrive.
create table public.discount_codes (
  id bigint generated always as identity primary key,
  edition_id bigint not null references public.editions (id) on delete cascade,
  -- Stored in capitals, so buyers can type it in any case.
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),
  kind text not null check (kind in ('percent', 'amount')),
  -- A whole percentage, or US cents.
  value integer not null check (value > 0),
  -- How many tickets it can be used for; null is no limit.
  max_uses integer check (max_uses > 0),
  -- Turned off, a code stays for the orders that used it but buyers can't enter it.
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (edition_id, code),
  constraint discount_codes_percent_at_most_100 check (kind <> 'percent' or value <= 100)
);

alter table public.discount_codes enable row level security;

-- The code an order used and what it took off the tier's price. A code any order names can't be
-- deleted, so the record of who used it stays.
alter table public.orders
  add column discount_code_id bigint references public.discount_codes (id),
  add column discount_cents integer not null default 0 check (discount_cents >= 0);

create index orders_by_discount_code on public.orders (discount_code_id) where discount_code_id is not null;

-- The Archive keeps every change, and can restore a removed code.
create trigger log_change_write after insert or update on public.discount_codes
  for each row execute function public.log_change();
create trigger log_change_delete before delete on public.discount_codes
  for each row execute function public.log_change();
