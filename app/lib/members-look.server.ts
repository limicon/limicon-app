/** When each member looks at the Members page, for who has joined since (docs/feature-profiles.md). */
import { FIRST_VISIT_DAYS, VISIT_GAP_MINUTES } from "./dashboard";
import type { Db } from "./db.server";

/**
 * Records that the member has opened the Members page. Returns when their last visit to it ended
 * (`previous`, null on their first) and the time to count newcomers from. A load more than an hour
 * after the one before starts a new visit. A first visit counts the past week, or from their last
 * visit to Members home if that was longer ago, so it has everyone the dashboard called new.
 */
export async function startMembersLook(sql: Db, userId: string): Promise<{ previous: Date | null; since: Date }> {
  // Locks the profile, so one being deleted at that moment is skipped.
  const [row] = await sql<{ previous: Date | null; since: Date }[]>`
    insert into public.members_page_looks as l (profile_id)
    select id from public.profiles where id = ${userId} for key share
    on conflict (profile_id) do update set
      previous_look_at = case when l.looked_at < now() - make_interval(mins => ${VISIT_GAP_MINUTES}) then l.looked_at else l.previous_look_at end,
      looked_at = now()
    returning previous_look_at as previous, coalesce(
      previous_look_at,
      least(now() - make_interval(days => ${FIRST_VISIT_DAYS}), (select p.previous_visit_at from public.profiles p where p.id = ${userId}))
    ) as since
  `;
  return row ?? { previous: null, since: new Date(Date.now() - FIRST_VISIT_DAYS * 864e5) };
}
