/**
 * The inbox's groups in the database (docs/feature-admin-console.md → Groups). Callers check that
 * the viewer can open the inbox, and that they're an admin before changing a group.
 */
import type { Db } from "./db.server";
import { GROUP_MAX } from "./inbox-groups";

export type InboxGroup = { id: string; name: string; isTeam: boolean; people: number };

/** Someone in a group. `key` names them for taking out: their profile id, or their address. */
export type GroupPerson = { key: string; name: string | null; email: string; byRole: boolean };

const COLUMNS = `g.id, g.name, g.built_in is not null as "isTeam"`;

/**
 * Everyone in the groups `which` picks, an address once: the accounts and addresses added, and for
 * the Organizing Team everyone holding a role who hasn't been taken out. Deactivated accounts stay
 * out, whichever way they're listed.
 */
const peopleOf = (db: Db, which: ReturnType<Db>) => db`
  select distinct on (x.group_id, x.email) x.group_id, x.profile_id, x.name, x.email, x.by_role
  from (
    select gp.group_id, p.id as profile_id, nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, lower(u.email) as email, false as by_role
    from public.inbox_group_people gp join public.profiles p on p.id = gp.profile_id join auth.users u on u.id = p.id
    where not gp.removed and p.deactivated_at is null and u.email is not null
    union all
    select gp.group_id, null, c.name, gp.email, false
    from public.inbox_group_people gp left join public.contacts c on c.email = gp.email
    where gp.email is not null and not exists (
      select 1 from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = gp.email and p.deactivated_at is not null
    )
    union all
    select t.id, p.id, nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), lower(u.email), true
    from public.inbox_groups t
    join public.profiles p on exists (select 1 from public.admin_permissions a where a.profile_id = p.id)
    join auth.users u on u.id = p.id
    where t.built_in = 'team' and p.deactivated_at is null and u.email is not null
      and not exists (select 1 from public.inbox_group_people gp where gp.group_id = t.id and gp.profile_id = p.id and gp.removed)
  ) x
  where ${which}
  order by x.group_id, x.email, x.by_role desc, x.profile_id nulls last
`;

/** The groups, the Organizing Team first, then by name. `q` keeps those whose name contains it. */
export async function listGroups(db: Db, q = ""): Promise<InboxGroup[]> {
  const like = `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db<InboxGroup[]>`
    with people as (${peopleOf(db, db`true`)})
    select ${db.unsafe(COLUMNS)}, (select count(*)::int from people x where x.group_id = g.id) as people
    from public.inbox_groups g
    where g.deleted_at is null and g.name ilike ${like}
    order by g.built_in is null, lower(g.name)
  `;
}

export async function getGroup(db: Db, groupId: string): Promise<InboxGroup | null> {
  return (await listGroups(db)).find((g) => g.id === groupId) ?? null;
}

/** The group whose name was typed into a To box, whatever its capitals. */
export async function findGroupByName(db: Db, name: string): Promise<InboxGroup | null> {
  const wanted = name.replace(/\s+/g, " ").trim().toLowerCase();
  return wanted ? ((await listGroups(db)).find((g) => g.name.toLowerCase() === wanted) ?? null) : null;
}

/** A group's people by name, those without one last. A deleted group has none. */
export async function listGroupPeople(db: Db, groupId: string): Promise<GroupPerson[]> {
  return db<GroupPerson[]>`
    with people as (${peopleOf(db, db`x.group_id = ${groupId}`)})
    select coalesce(x.profile_id::text, x.email) as key, x.name, x.email, x.by_role as "byRole"
    from people x join public.inbox_groups g on g.id = x.group_id and g.deleted_at is null
    order by x.name is null, lower(x.name), x.email
  `;
}

/** Makes a group, or answers "duplicate" when another has the name. */
export async function createGroup(db: Db, name: string, by: string): Promise<{ id: string } | "duplicate"> {
  const [row] = await db<{ id: string }[]>`
    insert into public.inbox_groups (name, created_by) values (${name}, ${by})
    on conflict (lower(name)) where deleted_at is null do nothing
    returning id
  `;
  return row ?? "duplicate";
}

/** Renames a group, except the Organizing Team. */
export async function renameGroup(db: Db, groupId: string, name: string): Promise<"ok" | "duplicate" | "not-found"> {
  const [taken] = await db`
    select 1 from public.inbox_groups where lower(name) = lower(${name}) and deleted_at is null and id <> ${groupId}
  `;
  if (taken) return "duplicate";
  const rows = await db`
    update public.inbox_groups set name = ${name} where id = ${groupId} and built_in is null and deleted_at is null returning id
  `;
  return rows.length ? "ok" : "not-found";
}

/** Deletes a group, except the Organizing Team. Emails already sent to it stay. */
export async function deleteGroup(db: Db, groupId: string): Promise<boolean> {
  const rows = await db`
    update public.inbox_groups set deleted_at = now() where id = ${groupId} and built_in is null and deleted_at is null returning id
  `;
  if (rows.length) await db`delete from public.inbox_group_people where group_id = ${groupId}`;
  return rows.length > 0;
}

/** Adds an address to a live group, as its account when it has one. */
export async function addToGroup(db: Db, groupId: string, email: string): Promise<"added" | "already" | "full" | "deactivated"> {
  const people = await listGroupPeople(db, groupId);
  if (people.some((p) => p.email === email)) return "already";
  if (people.length >= GROUP_MAX) return "full";
  const [account] = await db<{ id: string; deactivated: boolean }[]>`
    select p.id, p.deactivated_at is not null as deactivated from public.profiles p join auth.users u on u.id = p.id where lower(u.email) = ${email}
  `;
  if (account?.deactivated) return "deactivated";
  if (account) {
    await db`
      insert into public.inbox_group_people (group_id, profile_id) values (${groupId}, ${account.id})
      on conflict (group_id, profile_id) do update set removed = false
    `;
  } else {
    await db`insert into public.inbox_group_people (group_id, email) values (${groupId}, ${email}) on conflict do nothing`;
  }
  return "added";
}

/** Takes someone out, by their `key`. Someone in the Organizing Team through a role is marked as out, so they stay out. */
export async function removeFromGroup(db: Db, groupId: string, key: string): Promise<boolean> {
  const person = (await listGroupPeople(db, groupId)).find((p) => p.key === key);
  if (!person) return false;
  // The same address may be listed both as an account and on its own.
  await db`
    delete from public.inbox_group_people gp where gp.group_id = ${groupId} and (
      gp.email = ${person.email} or gp.profile_id in (select u.id from auth.users u where lower(u.email) = ${person.email})
    )
  `;
  if (person.byRole) {
    await db`insert into public.inbox_group_people (group_id, profile_id, removed) values (${groupId}, ${person.key}, true)`;
  }
  return true;
}
