-- Comp tickets issued by email before the person has an account (REG-9). The first time someone
-- signs in with the address, their new account gets the ticket, as an order of one like any
-- other comp, and the invitation is used up.
create table public.comp_invitations (
  email text not null check (email = lower(email)),
  edition_id bigint not null references public.editions (id) on delete cascade,
  tier_id bigint references public.ticket_tiers (id) on delete set null,
  invited_by uuid references public.profiles (id) on delete set null,
  invited_at timestamptz not null default now(),
  primary key (email, edition_id)
);

alter table public.comp_invitations enable row level security;

-- Give every new account a profile, with the name Google supplies when there is one, and turn
-- any admin or comp ticket invitations for its email address into roles and tickets.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  comp record;
  order_id bigint;
begin
  insert into public.profiles (id, first_name, last_name)
  values (
    new.id,
    new.raw_user_meta_data ->> 'given_name',
    new.raw_user_meta_data ->> 'family_name'
  );

  with used as (
    delete from public.admin_invitations
    where email = lower(new.email)
    returning permission, invited_by
  )
  insert into public.admin_permissions (profile_id, permission, granted_by)
  select new.id, permission, invited_by from used;

  for comp in
    delete from public.comp_invitations where email = lower(new.email)
    returning edition_id, tier_id
  loop
    insert into public.orders (edition_id, buyer_id, tier_id, status, completed_at)
    values (comp.edition_id, new.id, comp.tier_id, 'comp', now())
    returning id into order_id;
    insert into public.tickets (profile_id, edition_id, tier_id, status, order_id)
    values (new.id, comp.edition_id, comp.tier_id, 'comp', order_id);
  end loop;

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
