-- People register and pay before giving an email (docs/feature-tickets.md → Registration flow). Until
-- they verify one, what they've entered and paid for is kept here, for the browser holding `secret`
-- in a cookie. Verifying an email moves it all to that account and deletes the row. Holds personal
-- details, so the Archive leaves it out, and unpaid rows' details are erased after 30 days
-- (app/lib/guest-registration.server.ts). Like every table, RLS is enabled with no policies.
create table public.guest_registrations (
  id uuid primary key default gen_random_uuid(),
  edition_id bigint not null references public.editions (id) on delete cascade,
  -- Whoever holds it can finish this registration: it's in the browser's cookie and the link we
  -- email to someone who paid and left.
  secret uuid not null unique default gen_random_uuid(),
  first_name text not null,
  last_name text not null,
  -- {"city": {"answer": "Toronto", "at": "2027-01-05T12:00:00Z"}}, as rows of registration_answers.
  answers jsonb not null default '{}',
  tier_id bigint references public.ticket_tiers (id) on delete set null,
  questions_saved_at timestamptz,
  -- The address they asked to connect. It's theirs only once they've signed in with it.
  email text,
  -- When they last chose to connect with Google, which doesn't say which address until it's done.
  google_at timestamptz,
  -- The address they gave the payment page, for the link to finish.
  payer_email text,
  -- An account that already had a ticket when it verified, so this payment is one to refund.
  duplicate_for uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.guest_registrations enable row level security;

create index guest_registrations_by_email on public.guest_registrations (lower(email)) where email is not null;
create index guest_registrations_by_tier on public.guest_registrations (tier_id) where tier_id is not null;

-- An order belongs to an account or, until its buyer verifies an email, to a registration without one.
alter table public.orders
  alter column buyer_id drop not null,
  add column guest_id uuid references public.guest_registrations (id) on delete cascade,
  add constraint orders_have_a_buyer check (buyer_id is not null or guest_id is not null);

create index orders_by_guest on public.orders (guest_id) where guest_id is not null;

-- The email to someone who paid and hasn't connected an address yet.
alter table public.email_outbox
  add column guest_id uuid references public.guest_registrations (id) on delete cascade;

-- Registering no longer has a profile step: the tour comes next, and the Members home asks for a bio.
update public.registrations set welcome_step = 'tour' where welcome_step = 'profile';

-- The profile reminder goes a day after someone gets in, if their bio is still empty by then.
create or replace function public.queue_profile_reminder() returns trigger
language plpgsql as $$
begin
  if new.welcome_step is not null and (tg_op = 'INSERT' or old.welcome_step is null) then
    insert into public.email_outbox (automation, profile_id, ticket_id, dedupe, send_after)
    select 'profile_unfinished', new.profile_id, t.id, 'profile_unfinished:' || new.edition_id || ':' || new.profile_id, now() + interval '24 hours'
    from public.tickets t
    where t.profile_id = new.profile_id and t.edition_id = new.edition_id and t.status in ('paid', 'comp')
    limit 1
    on conflict (dedupe) do nothing;
  end if;
  return null;
end;
$$;

-- Two questions, both required. The others are now in the Members area's Choose Your Own Adventure
-- form; answers already given stay. Wording admins changed is kept.
delete from public.registration_fields
where key in ('session_wish', 'topic_wish', 'practice_wish', 'conversation_wish', 'meet_wish', 'feeling_wish', 'hope')
  or (key = 'hopes_note' and label = 'Answer any that speak to you. They help hosts and other members find you.');
update public.registration_fields set label = 'Two quick questions' where key = 'hopes_heading' and label = 'What you hope for';
update public.registration_fields set required = true where key in ('heard_about', 'contribution');
update public.registration_fields f
set sort_order = case f.key when 'heard_about' then pair.first else pair.second end
from (
  select edition_id, min(sort_order) as first, max(sort_order) as second
  from public.registration_fields where key in ('heard_about', 'contribution')
  group by edition_id having count(*) = 2
) pair
where f.edition_id = pair.edition_id and f.key in ('heard_about', 'contribution');

-- Their headline puts them on a page of their own (`splitFields`), so a form whose headline was
-- removed gets it back. Otherwise they'd join the section above, the location.
with missing as (
  select edition_id, min(sort_order) as at
  from public.registration_fields where key in ('heard_about', 'contribution')
  group by edition_id
  having not exists (
    select 1 from public.registration_fields h where h.edition_id = registration_fields.edition_id and h.key = 'hopes_heading'
  )
), moved as (
  update public.registration_fields f set sort_order = f.sort_order + 1
  from missing where f.edition_id = missing.edition_id and f.sort_order >= missing.at
)
insert into public.registration_fields (edition_id, key, kind, label, sort_order)
select edition_id, 'hopes_heading', 'headline', 'Two quick questions', at from missing;
