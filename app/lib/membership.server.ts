import type { Db } from "~/lib/db.server";
import { membershipStatus, type Membership } from "~/lib/membership";

/** Whether `email` is the sign-in address of someone who can open the current edition's Members area. */
export async function isMemberEmail(sql: Db, email: string): Promise<boolean> {
  const [user] = await sql<{ id: string }[]>`select id from auth.users where lower(email) = ${email.toLowerCase()} limit 1`;
  if (!user) return false;
  const { status, mustRegister } = await getMembership(sql, user.id);
  return status === "member" && !mustRegister;
}

/**
 * Looks up whether `userId` may open the current edition's Members area. The current edition is
 * the latest one that's live (docs/feature-admin-console.md → Limicon Events). Pass the signed-in member's id, or null for a visitor.
 */
export async function getMembership(sql: Db, userId: string | null): Promise<Membership> {
  const [row] = await sql<
    { id: number; year: number; firstDay: string | null; lastDay: string | null; hasTicket: boolean; isAdmin: boolean; hostFormOpen: boolean; ended: boolean; mustRegister: boolean; deactivated: boolean; selfDeactivated: boolean }[]
  >`
    select
      e.id,
      e.year,
      to_char(e.starts_on, 'YYYY-MM-DD') as "firstDay",
      to_char(e.ends_on, 'YYYY-MM-DD') as "lastDay",
      e.host_form_open as "hostFormOpen",
      coalesce(e.ends_at <= now(), false) as "ended",
      exists (
        select 1 from public.tickets t
        where t.profile_id = ${userId} and t.edition_id = e.id and t.status in ('paid', 'comp')
      ) as "hasTicket",
      exists (
        select 1 from public.tickets t
        where t.profile_id = ${userId} and t.edition_id = e.id and t.status = 'comp'
      ) and not exists (
        select 1 from public.registrations r
        where r.profile_id = ${userId} and r.edition_id = e.id and r.welcome_step is not null
      ) as "mustRegister",
      exists (
        select 1 from public.admin_permissions a where a.profile_id = ${userId}
      ) as "isAdmin",
      exists (
        select 1 from public.profiles p where p.id = ${userId} and p.deactivated_at is not null
      ) as "deactivated",
      exists (
        select 1 from public.profiles p
        where p.id = ${userId} and p.deactivated_at is not null and p.deactivated_by = p.id
      ) as "selfDeactivated"
    from public.editions e
    where e.live
    order by e.year desc
    limit 1
  `;
  const deactivated = row?.deactivated ?? false;
  const isAdmin = (row?.isAdmin ?? false) && !deactivated;
  return {
    edition: row ? { id: Number(row.id), year: row.year, firstDay: row.firstDay, lastDay: row.lastDay } : null,
    isAdmin,
    canHost: isAdmin || ((row?.hostFormOpen ?? false) && !(row?.ended ?? false)),
    ended: row?.ended ?? false,
    mustRegister: row?.mustRegister ?? false,
    selfDeactivated: row?.selfDeactivated ?? false,
    status: membershipStatus({ signedIn: userId !== null, hasTicket: row?.hasTicket ?? false, isAdmin, deactivated }),
  };
}
