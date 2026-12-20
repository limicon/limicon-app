/**
 * What follows paying for a ticket, or a comp ticket holder's questions: setting up a profile,
 * then the welcome tour. Each is done once per edition. Callers pass the signed-in member's id,
 * never one from the request.
 */
import type { Db } from "~/lib/db.server";
import type { ProfileEdit } from "~/lib/profile-form";

export type Welcome = { step: "profile" | "tour" | "done"; tourStop: number };

/** The member's place in these steps, or null if they haven't reached them. */
export async function getWelcome(sql: Db, userId: string, editionId: number): Promise<Welcome | null> {
  const [row] = await sql<Welcome[]>`
    select welcome_step as step, tour_stop as "tourStop" from public.registrations
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step is not null
  `;
  return row ?? null;
}

/**
 * Moves a comp ticket holder who has finished the questions on to their profile, which opens the
 * Members area to them. The caller has checked their saved answers.
 */
export async function finishCompQuestions(sql: Db, userId: string, editionId: number) {
  await sql`
    update public.registrations r set welcome_step = 'profile', updated_at = now()
    where r.profile_id = ${userId} and r.edition_id = ${editionId} and r.welcome_step is null
      and exists (select 1 from public.tickets t
                  where t.profile_id = r.profile_id and t.edition_id = r.edition_id and t.status = 'comp')
  `;
}

/** Whether the member's ticket for the edition is a comp, which they didn't choose or pay for. */
export async function holdsComp(sql: Db, userId: string, editionId: number): Promise<boolean> {
  const [row] = await sql<{ comp: boolean }[]>`
    select exists (select 1 from public.tickets
                   where profile_id = ${userId} and edition_id = ${editionId} and status = 'comp') as comp
  `;
  return row?.comp ?? false;
}

/** Moves on from setting up the profile to the tour. */
export async function finishProfileStep(sql: Db, userId: string, editionId: number) {
  await sql`
    update public.registrations set welcome_step = 'tour', updated_at = now()
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step = 'profile'
  `;
}

/** Keeps the tour's current stop, for a member who leaves partway. */
export async function saveTourStop(sql: Db, userId: string, editionId: number, stop: number) {
  await sql`
    update public.registrations set tour_stop = ${stop}, updated_at = now()
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step = 'tour'
  `;
}

/** Ends the tour, whether finished or skipped. */
export async function finishTour(sql: Db, userId: string, editionId: number) {
  await sql`
    update public.registrations set welcome_step = 'done', updated_at = now()
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step = 'tour'
  `;
}

/**
 * Whether the member has been here before: a ticket or answers from an earlier edition, or
 * something already on their profile beyond their name. They may skip setting up their profile.
 */
export async function isReturning(sql: Db, userId: string, editionId: number, profile: ProfileEdit): Promise<boolean> {
  const filledIn = [profile.avatarKey, profile.headline, profile.bio, profile.location, profile.businessName, profile.musicKey];
  const lists = [profile.titles, profile.links, profile.skills, profile.interests, profile.projects];
  if (filledIn.some(Boolean) || lists.some((list) => list.length > 0)) return true;
  const [row] = await sql<{ found: boolean }[]>`
    select exists (
      select 1 from public.editions e
      where e.year < (select year from public.editions where id = ${editionId})
        and (exists (select 1 from public.tickets t
                     where t.profile_id = ${userId} and t.edition_id = e.id and t.status <> 'refunded')
          or exists (select 1 from public.registration_answers a
                     where a.profile_id = ${userId} and a.edition_id = e.id))
    ) as found
  `;
  return row?.found ?? false;
}
