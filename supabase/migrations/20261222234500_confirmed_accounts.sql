-- Anyone can start an account for any address through Supabase Auth's public endpoints, and opening
-- the link emailed to that address confirms it. So admin and comp ticket invitations wait for that.
--
-- Gives every new account a profile, with the name Google supplies when there is one. Once its
-- address is confirmed, at the start or later, turns any invitations for it into roles, with their
-- teams, and tickets.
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
  if tg_op = 'INSERT' then
    insert into public.profiles (id, first_name, last_name)
    values (
      new.id,
      new.raw_user_meta_data ->> 'given_name',
      new.raw_user_meta_data ->> 'family_name'
    );
  end if;

  if new.email_confirmed_at is null then
    return new;
  end if;

  with used as (
    delete from public.admin_invitations
    where email = lower(new.email)
    returning permission, invited_by, teams
  )
  insert into public.admin_permissions (profile_id, permission, granted_by, teams)
  select new.id, permission, invited_by, teams from used
  -- An admin can give the account the role on the Users page before it's confirmed.
  on conflict do nothing;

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

create trigger on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.handle_new_user();
