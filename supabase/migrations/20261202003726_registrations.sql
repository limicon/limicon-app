-- Where each person is in registering for an edition, so anyone who stops partway returns to
-- their step. Their answers stay in registration_answers. This only tracks progress, so the
-- Archive leaves it out. Like every table, RLS is enabled with no policies.
create table public.registrations (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  edition_id bigint not null references public.editions (id) on delete cascade,
  -- The tier chosen beside the contact details. An order is only made at checkout, so pending
  -- orders still mean checkouts that were started. A removed tier asks the person to choose again.
  tier_id bigint references public.ticket_tiers (id) on delete set null,
  -- When the questions after the contact details were first saved.
  questions_saved_at timestamptz,
  -- What's left after paying or, for comp tickets, after the questions. Null until then. The
  -- Members area is closed to comp ticket holders while it's null, or while they have no row.
  -- Paid tickets from before this table don't need one.
  welcome_step text check (welcome_step in ('profile', 'tour', 'done')),
  -- The welcome tour's current stop, from 0.
  tour_stop smallint not null default 0 check (tour_stop >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, edition_id)
);

alter table public.registrations enable row level security;

create index registrations_by_tier on public.registrations (tier_id) where tier_id is not null;
