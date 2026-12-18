-- Which teams an admin is on (docs/feature-admin-console.md → Access). Kept on the Admin role's own
-- row, so losing the role takes the person off its teams.
alter table public.admin_permissions
  add column teams text[] not null default '{}',
  add constraint admin_permissions_teams check (teams <@ array['organizing', 'tech'] and (permission = 'full' or teams = '{}'));
alter table public.admin_invitations
  add column teams text[] not null default '{}',
  add constraint admin_invitations_teams check (teams <@ array['organizing', 'tech'] and (permission = 'full' or teams = '{}'));

-- The inbox group that emails a team: its people are the team's, not rows of inbox_group_people.
alter table public.inbox_groups
  add column team text unique check (team is null or (team in ('organizing', 'tech') and deleted_at is null));

update public.inbox_groups set team = 'organizing' where lower(name) = 'limicon organizing team' and deleted_at is null;
update public.inbox_groups set team = 'tech' where lower(name) = 'limicon tech team' and deleted_at is null;
insert into public.inbox_groups (name, team)
select v.name, v.team from (values ('Limicon Organizing Team', 'organizing'), ('Limicon Tech Team', 'tech')) v (name, team)
where not exists (select 1 from public.inbox_groups g where g.team = v.team);

-- Admins already listed in a team's group are on that team.
update public.admin_permissions a set teams = x.teams
from (
  select u.id, array_agg(distinct g.team) as teams
  from public.inbox_group_people gp
  join public.inbox_groups g on g.id = gp.group_id and g.team is not null
  join auth.users u on u.id = gp.profile_id or lower(u.email) = gp.email
  group by u.id
) x
where a.profile_id = x.id and a.permission = 'full';
update public.admin_invitations i set teams = x.teams
from (
  select gp.email, array_agg(distinct g.team) as teams
  from public.inbox_group_people gp join public.inbox_groups g on g.id = gp.group_id and g.team is not null
  where gp.email is not null
  group by gp.email
) x
where i.email = x.email and i.permission = 'full';

-- Give every new account a profile, with the name Google supplies when there is one, and turn
-- any admin or comp ticket invitations for its email address into roles, with their teams, and tickets.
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
    returning permission, invited_by, teams
  )
  insert into public.admin_permissions (profile_id, permission, granted_by, teams)
  select new.id, permission, invited_by, teams from used;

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
