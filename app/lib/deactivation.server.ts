/**
 * Deactivating accounts, by the member in Settings (AUTH-4) or an admin in the console (MSG-4),
 * and reactivating them. A deactivated account keeps its data, but holds no roles, and hosts and
 * attends nothing that hasn't ended. Callers check who may do this, and that admins use the
 * console only on other people's accounts.
 */
import { ADMIN_ROLE } from "~/lib/admin-roles";
import { setUserRoles } from "~/lib/admin-roles.server";
import type { Db } from "~/lib/db.server";
import { cancelRsvp } from "~/lib/rsvps.server";
import { uninviteOnTakeOff } from "~/lib/sessions.server";

/** The reason recorded for each role a deactivated account loses. */
export const DEACTIVATED_REASON = "Account was deactivated";

/**
 * Deactivates `profileId`'s account for `by`, who is the member or an admin. All together:
 * - It loses every role, under the usual rules (`checkRoleChange`): admins can't deactivate
 *   another admin, and the only admin can't deactivate their own account.
 * - Sessions it hosts that haven't ended come off the calendar as drafts, without their RSVPs.
 * - It's removed as a co-host of sessions that haven't ended, which stay with their host.
 * - Its RSVPs and waitlist spots for sessions that haven't ended are cancelled, and each place it
 *   frees goes to the first person waiting.
 *
 * Ended sessions stay as they were, as the record of what happened.
 */
export async function deactivateAccount(
  sql: Db,
  { profileId, by }: { profileId: string; by: string },
): Promise<{ ok: true } | { ok: false; problem: string }> {
  return sql.begin(async (begun) => {
    const tx = begun as unknown as Db;
    // Not `for update`, which an RSVP by the same person would wait on while holding its session.
    const [profile] = await tx<{ deactivated: boolean }[]>`
      select deactivated_at is not null as deactivated from public.profiles where id = ${profileId} for no key update
    `;
    if (!profile || profile.deactivated) return { ok: false as const, problem: "This account is already deactivated." };

    const roles = await setUserRoles(tx, profileId, [], by, DEACTIVATED_REASON);
    if (!roles.ok) return roles;

    const hosted = await tx<{ id: string }[]>`
      select s.id from public.sessions s
      where s.published and (s.ends_at is null or s.ends_at > now())
        and exists (
          select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${profileId} and h.role = 'host'
        )
      order by s.id
      for update
    `;
    for (const { id } of hosted) {
      await uninviteOnTakeOff(tx, id);
      await tx`update public.sessions set published = false, updated_at = now() where id = ${id}`;
    }
    await tx`
      delete from public.session_hosts h using public.sessions s
      where h.session_id = s.id and h.profile_id = ${profileId} and h.role = 'co-host'
        and (s.ends_at is null or s.ends_at > now())
    `;
    const attending = await tx<{ id: string }[]>`
      select s.id from public.session_rsvps r join public.sessions s on s.id = r.session_id
      where r.profile_id = ${profileId} and (s.ends_at is null or s.ends_at > now())
      order by s.id
    `;
    for (const { id } of attending) await cancelRsvp(tx, { sessionId: id, userId: profileId });

    await tx`
      update public.profiles set deactivated_at = now(), deactivated_by = ${by}, updated_at = now()
      where id = ${profileId}
    `;
    return { ok: true as const };
  }) as Promise<{ ok: true } | { ok: false; problem: string }>;
}

/**
 * Reopens an account. Its roles, RSVPs, co-hosting and sessions' places on the calendar don't
 * come back.
 */
export async function reactivateAccount(sql: Db, profileId: string) {
  await sql`
    update public.profiles set deactivated_at = null, deactivated_by = null, updated_at = now()
    where id = ${profileId}
  `;
}

/** Whether the person is the only active admin, who can't deactivate their own account. */
export async function isOnlyAdmin(sql: Db, userId: string): Promise<boolean> {
  const [row] = await sql<{ only: boolean }[]>`
    select coalesce(bool_or(a.profile_id = ${userId}) and count(*) = 1, false) as only
    from public.admin_permissions a join public.profiles p on p.id = a.profile_id
    where a.permission = ${ADMIN_ROLE} and p.deactivated_at is null
  `;
  return row?.only ?? false;
}
