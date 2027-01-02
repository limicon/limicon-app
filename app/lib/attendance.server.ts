/**
 * Recording who came to a session (docs/feature-sessions.md → Attendance): through the Join
 * link, or ticked off by a host or an admin. A "Session participants only" recording opens for them.
 */
import type { Db } from "~/lib/db.server";
import { isUuid } from "~/lib/uuid";

/**
 * Follows a member's Join link: the meeting's address when they host the session or have a
 * place, else null and the session's page offers the RSVP. A member with a place who follows it
 * from 15 minutes before the start until the end is recorded as having come; earlier, such as
 * checking the link the day before, doesn't count. Following it again once the session has started
 * replaces an early time, so View RSVPs stops noting that they joined early.
 */
export async function joinSession(sql: Db, args: { sessionId: string; userId: string; editionId: number }): Promise<string | null> {
  const { sessionId, userId, editionId } = args;
  if (!isUuid(sessionId)) return null;
  const [row] = await sql<{ link: string | null; hosting: boolean; registered: boolean; open: boolean; startsAt: Date }[]>`
    select s.meeting_link as link,
           exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${userId}) as hosting,
           exists (
             select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${userId} and r.status = 'registered'
           ) as registered,
           now() >= s.starts_at - interval '15 minutes' and now() < s.ends_at as open, s.starts_at as "startsAt"
    from public.sessions s
    where s.id = ${sessionId} and s.edition_id = ${editionId} and s.published
  `;
  if (!row?.link || !(row.hosting || row.registered)) return null;
  if (row.registered && !row.hosting && row.open) {
    await sql`
      insert into public.session_attendance (session_id, profile_id) values (${sessionId}, ${userId})
      on conflict (session_id, profile_id) do update set joined_at = excluded.joined_at
        where session_attendance.marked_by is null and session_attendance.joined_at < ${row.startsAt} and excluded.joined_at >= ${row.startsAt}
    `;
  }
  return row.link;
}

/**
 * A host or an admin ticks someone off as having come, or unticks them, once the session has
 * started. Anyone with a ticket for the session's edition can be added, RSVP or not, since some
 * come without one. Nobody marks themselves: an admin who could would open any participants-only
 * recording. False when the viewer may not mark this session, it hasn't started, or the person
 * can't be added.
 */
export async function setAttendance(
  sql: Db,
  args: { sessionId: string; markerId: string; isAdmin: boolean; profileId: string; attended: boolean },
): Promise<boolean> {
  const { sessionId, markerId, isAdmin, profileId, attended } = args;
  if (!isUuid(sessionId) || !isUuid(profileId) || profileId.toLowerCase() === markerId) return false;
  const [session] = await sql<{ editionId: number }[]>`
    select s.edition_id::int as "editionId" from public.sessions s
    where s.id = ${sessionId} and s.published and now() >= s.starts_at
      and (${isAdmin} or exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${markerId}))
  `;
  if (!session) return false;
  if (!attended) {
    await sql`delete from public.session_attendance where session_id = ${sessionId} and profile_id = ${profileId}`;
    return true;
  }
  const added = await sql`
    insert into public.session_attendance (session_id, profile_id, marked_by)
    select ${sessionId}, p.id, ${markerId} from public.profiles p
    where p.id = ${profileId} and p.deactivated_at is null
      and not exists (select 1 from public.session_hosts h where h.session_id = ${sessionId} and h.profile_id = p.id)
      and (
        exists (select 1 from public.session_rsvps r where r.session_id = ${sessionId} and r.profile_id = p.id)
        or exists (
          select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${session.editionId} and t.status in ('paid', 'comp')
        )
      )
    on conflict (session_id, profile_id) do nothing
    returning 1
  `;
  if (added.length > 0) return true;
  const [already] = await sql`select 1 from public.session_attendance where session_id = ${sessionId} and profile_id = ${profileId}`;
  return Boolean(already);
}
