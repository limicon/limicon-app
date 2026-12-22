/**
 * Admin roles in the database: listing and saving them, giving people roles, and reading what a
 * person may do. Callers that change roles check the viewer is an admin.
 */
import { type AdminTeam, ADMIN_ROLE, ALL_PRIVILEGES, checkRoleChange, isPrivilege, ORGANIZING_ONLY, roleKeyFromName, type Privilege, type Role } from "~/lib/admin-roles";
import type { Db } from "~/lib/db.server";

type RoleRow = { key: string; name: string; privileges: string[]; builtIn: boolean; holders: number };

function toRole(row: RoleRow): Role {
  return {
    ...row,
    privileges: row.key === ADMIN_ROLE ? [...ALL_PRIVILEGES] : row.privileges.filter((p) => isPrivilege(p) && p !== "admin") as Privilege[],
  };
}

/** Every role, Admin first, with how many people hold each. */
export async function listRoles(sql: Db): Promise<Role[]> {
  const rows = await sql<RoleRow[]>`
    select r.key, r.name, r.privileges, r.built_in as "builtIn",
           (select count(*) from public.admin_permissions a where a.permission = r.key)::int as holders
    from public.admin_roles r
    order by r.built_in desc, lower(r.name)
  `;
  return rows.map(toRole);
}

export async function getRole(sql: Db, key: string): Promise<Role | null> {
  return (await listRoles(sql)).find((r) => r.key === key) ?? null;
}

/** What the person may do in the console: every privilege their roles give, added together, and `organizing` on that team. */
export async function getPrivileges(sql: Db, userId: string): Promise<Set<Privilege>> {
  const rows = await sql<(RoleRow & { teams: AdminTeam[] })[]>`
    select r.key, r.name, r.privileges, r.built_in as "builtIn", 0 as holders, a.teams
    from public.admin_permissions a join public.admin_roles r on r.key = a.permission
    where a.profile_id = ${userId}
  `;
  return new Set(rows.flatMap((row) => [...toRole(row).privileges, ...(row.teams.includes("organizing") ? (["organizing"] as const) : [])]));
}

/** The keys of the roles a person holds. */
export async function getUserRoles(sql: Db, profileId: string): Promise<string[]> {
  const rows = await sql<{ permission: string }[]>`select permission from public.admin_permissions where profile_id = ${profileId}`;
  return rows.map((r) => r.permission);
}

/** Creates a role, or returns "duplicate" when another role has the name. */
export async function createRole(sql: Db, name: string, privileges: Privilege[]): Promise<{ key: string } | "duplicate"> {
  const existing = await sql<{ key: string; name: string }[]>`select key, name from public.admin_roles`;
  if (existing.some((r) => r.name.toLowerCase() === name.toLowerCase())) return "duplicate";
  const key = roleKeyFromName(name, new Set(existing.map((r) => r.key)));
  await sql`insert into public.admin_roles (key, name, privileges) values (${key}, ${name}, ${privileges}::text[])`;
  return { key };
}

/** Renames a role or changes what it may do. The built-in Admin role can't change, and a role deleted meanwhile is "not-found". */
export async function updateRole(sql: Db, key: string, name: string, privileges: Privilege[]): Promise<"saved" | "duplicate" | "built-in" | "not-found"> {
  if (key === ADMIN_ROLE) return "built-in";
  const clash = await sql`select 1 from public.admin_roles where lower(name) = lower(${name}) and key <> ${key}`;
  if (clash.length) return "duplicate";
  const saved = await sql`update public.admin_roles set name = ${name}, privileges = ${privileges}::text[] where key = ${key} and not built_in returning 1`;
  return saved.length ? "saved" : "not-found";
}

/** Deletes a role nobody holds or is invited to. Returns false otherwise. */
export async function deleteRole(sql: Db, key: string): Promise<boolean> {
  const rows = await sql`
    delete from public.admin_roles r
    where r.key = ${key} and not r.built_in
      and not exists (select 1 from public.admin_permissions a where a.permission = r.key)
      and not exists (select 1 from public.admin_invitations i where i.permission = r.key)
    returning key
  `;
  return rows.length > 0;
}

/**
 * Sets the roles a person holds to `roleKeys`, adding and removing as needed, for the admin `by`.
 * Admins may give anyone Admin, but only take it from themselves while another admin remains, and
 * taking any role away needs a `reason` (`checkRoleChange`), recorded in `admin_role_removals`.
 * A deactivated account can't be given roles, and deactivated admins don't count as another admin.
 * Unknown role keys are ignored. `teams` are the teams the person is on as an admin; left out,
 * they stay as they are.
 */
export async function setUserRoles(
  sql: Db,
  profileId: string,
  roleKeys: string[],
  by: string,
  reason?: string,
  teams?: AdminTeam[],
): Promise<{ ok: true } | { ok: false; problem: string }> {
  return sql.begin(async (tx) => {
    // Locked, so a deactivation at the same moment can't leave its account holding a role.
    const [profile] = await tx<{ deactivated: boolean }[]>`
      select deactivated_at is not null as deactivated from public.profiles where id = ${profileId} for no key update
    `;
    const known = new Set((await tx<{ key: string }[]>`select key from public.admin_roles`).map((r) => r.key));
    const next = [...new Set(roleKeys.filter((k) => known.has(k)))];
    const current = (await tx<{ permission: string }[]>`
      select permission from public.admin_permissions where profile_id = ${profileId} for update
    `).map((r) => r.permission);
    const [row] = await tx<{ others: number }[]>`
      select count(*)::int as others
      from public.admin_permissions a join public.profiles p on p.id = a.profile_id
      where a.permission = ${ADMIN_ROLE} and a.profile_id <> ${profileId} and p.deactivated_at is null
    `;
    const others = row?.others ?? 0;
    const check = checkRoleChange({ current, next, isSelf: profileId === by, otherAdmins: others, reason });
    if (!check.ok) return check;
    if (profile?.deactivated && next.some((k) => !current.includes(k))) {
      return { ok: false as const, problem: "This account is deactivated. Reactivate it before giving it a role." };
    }
    if (teams && next.includes(ADMIN_ROLE)) {
      const [held] = await tx<{ teams: AdminTeam[] }[]>`select teams from public.admin_permissions where profile_id = ${profileId} and permission = ${ADMIN_ROLE}`;
      if (!(await mayChangeTeams(tx as unknown as Db, by, held?.teams ?? [], teams))) return { ok: false as const, problem: ORGANIZING_ONLY };
    }
    await tx`
      with removed as (
        delete from public.admin_permissions where profile_id = ${profileId} and permission <> all(${next})
        returning permission
      )
      insert into public.admin_role_removals (profile_id, role_key, role_name, removed_by, reason)
      select ${profileId}, removed.permission, r.name, ${by}, ${reason?.trim() ?? ""}
      from removed join public.admin_roles r on r.key = removed.permission
    `;
    for (const key of next.filter((k) => !current.includes(k))) {
      await tx`insert into public.admin_permissions (profile_id, permission, granted_by) values (${profileId}, ${key}, ${by})`;
    }
    if (teams && next.includes(ADMIN_ROLE)) await setAdminTeams(tx as unknown as Db, { profileId }, teams, by);
    return { ok: true as const };
  }) as Promise<{ ok: true } | { ok: false; problem: string }>;
}

/**
 * Whether `by` may change someone's teams from `was` to `next`. The Organizing Team sees Discussions,
 * so only its own members change who's on it, or any admin while nobody active is.
 */
export async function mayChangeTeams(sql: Db, by: string, was: AdminTeam[], next: AdminTeam[]): Promise<boolean> {
  if (was.includes("organizing") === next.includes("organizing")) return true;
  const [row] = await sql<{ may: boolean }[]>`
    select coalesce(bool_or(a.profile_id = ${by}), true) as may
    from public.admin_permissions a join public.profiles p on p.id = a.profile_id
    where a.permission = ${ADMIN_ROLE} and 'organizing' = any (a.teams) and p.deactivated_at is null
  `;
  return row!.may;
}

/** Puts an admin, or someone invited to be one, on these teams and no others, for the admin `by`. */
export async function setAdminTeams(sql: Db, who: { profileId: string } | { email: string }, teams: AdminTeam[], by: string): Promise<"saved" | "not-found" | "organizing-only"> {
  const [held] = "profileId" in who
    ? await sql<{ teams: AdminTeam[] }[]>`select teams from public.admin_permissions where profile_id = ${who.profileId} and permission = ${ADMIN_ROLE}`
    : await sql<{ teams: AdminTeam[] }[]>`select teams from public.admin_invitations where email = ${who.email} and permission = ${ADMIN_ROLE}`;
  if (!held) return "not-found";
  if (!(await mayChangeTeams(sql, by, held.teams, teams))) return "organizing-only";
  const rows = "profileId" in who
    ? await sql`
        update public.admin_permissions set teams = ${teams}::text[]
        where profile_id = ${who.profileId} and permission = ${ADMIN_ROLE} returning 1`
    : await sql`
        update public.admin_invitations set teams = ${teams}::text[]
        where email = ${who.email} and permission = ${ADMIN_ROLE} returning 1`;
  return rows.length ? "saved" : "not-found";
}

export type RoleRemoval = {
  id: number;
  profileId: string;
  person: string | null;
  roleName: string;
  removedBy: string | null;
  reason: string;
  removedAt: Date;
};

/** Removals from roles, newest first: one person's when `profileId` is given, else everyone's. */
export async function listRoleRemovals(sql: Db, { profileId, limit = 50 }: { profileId?: string; limit?: number } = {}): Promise<RoleRemoval[]> {
  const name = (p: string, u: string) => sql.unsafe(`coalesce(nullif(trim(concat_ws(' ', ${p}.first_name, ${p}.last_name)), ''), ${u}.email)`);
  const rows = await sql<RoleRemoval[]>`
    select x.id::int as id, x.profile_id as "profileId", ${name("p", "pu")} as person, x.role_name as "roleName",
           ${name("b", "bu")} as "removedBy", x.reason, x.removed_at as "removedAt"
    from public.admin_role_removals x
    join public.profiles p on p.id = x.profile_id left join auth.users pu on pu.id = p.id
    left join public.profiles b on b.id = x.removed_by left join auth.users bu on bu.id = b.id
    where ${profileId ? sql`x.profile_id = ${profileId}` : sql`true`}
    order by x.removed_at desc, x.id desc
    limit ${limit}
  `;
  return rows.map((r) => ({ ...r, removedAt: new Date(r.removedAt) }));
}

/** The names of the roles a person holds, Admin first, for showing beside their name. */
export async function getRoleNames(sql: Db, profileId: string): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    select r.name from public.admin_permissions a join public.admin_roles r on r.key = a.permission
    where a.profile_id = ${profileId}
    order by r.built_in desc, lower(r.name)
  `;
  return rows.map((r) => r.name);
}
