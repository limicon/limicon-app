/**
 * What follows paying for a ticket, or a comp ticket holder's questions: the welcome tour, once per
 * edition. Callers pass the signed-in member's id, never one from the request.
 */
import type { Db } from "~/lib/db.server";

export type Welcome = { step: "tour" | "done"; tourStop: number };

/** The member's place in the tour, or null if they haven't reached it. */
export async function getWelcome(sql: Db, userId: string, editionId: number): Promise<Welcome | null> {
  const [row] = await sql<Welcome[]>`
    select case welcome_step when 'done' then 'done' else 'tour' end as step, tour_stop as "tourStop" from public.registrations
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step is not null
  `;
  return row ?? null;
}

/**
 * Opens the Members area to a comp ticket holder who has finished the questions. The caller has
 * checked their saved answers.
 */
export async function finishCompQuestions(sql: Db, userId: string, editionId: number) {
  await sql`
    update public.registrations r set welcome_step = 'tour', updated_at = now()
    where r.profile_id = ${userId} and r.edition_id = ${editionId} and r.welcome_step is null
      and exists (select 1 from public.tickets t
                  where t.profile_id = r.profile_id and t.edition_id = r.edition_id and t.status = 'comp')
  `;
}

/** Keeps the tour's current stop, for a member who leaves partway. */
export async function saveTourStop(sql: Db, userId: string, editionId: number, stop: number) {
  await sql`
    update public.registrations set tour_stop = ${stop}, updated_at = now()
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step <> 'done'
  `;
}

/** Ends the tour, whether finished or skipped. */
export async function finishTour(sql: Db, userId: string, editionId: number) {
  await sql`
    update public.registrations set welcome_step = 'done', updated_at = now()
    where profile_id = ${userId} and edition_id = ${editionId} and welcome_step is not null
  `;
}
