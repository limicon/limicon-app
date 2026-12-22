/**
 * Recording who came to a session (docs/feature-sessions.md → Attendance): through the Join
 * link, or ticked off by a host. A "Session participants only" recording opens for them.
 */
import type { Db } from "~/lib/db.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Follows a member's Join link: the meeting's address when they host the session or have a
 * place, else null and the session's page offers the RSVP. A member with a place who follows it
 * from 15 minutes before the start until the end is recorded as having come; earlier, such as
 * checking the link the day before, doesn't count.
 */
export async function joinSession(sql: Db, args: { sessionId: string; userId: string; editionId: number }): Promise<string | null> {
  const { sessionId, userId, editionId } = args;
  if (!UUID.test(sessionId)) return null;
  const [row] = await sql<{ link: string | null; hosting: boolean; registered: boolean; open: boolean }[]>`
    select s.meeting_link as link,
           exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${userId}) as hosting,
           exists (
             select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${userId} and r.status = 'registered'
           ) as registered,
           now() >= s.starts_at - interval '15 minutes' and now() < s.ends_at as open
    from public.sessions s
    where s.id = ${sessionId} and s.edition_id = ${editionId} and s.published
  `;
  if (!row?.link || !(row.hosting || row.registered)) return null;
  if (row.registered && !row.hosting && row.open) {
    await sql`
      insert into public.session_attendance (session_id, profile_id) values (${sessionId}, ${userId})
      on conflict do nothing
    `;
  }
  return row.link;
}

/**
 * A host ticks someone off as having come, or unticks them, once the session is about to start.
 * Anyone with a ticket for the session's edition can be added, RSVP or not, since some come
 * without one. False when the viewer doesn't host it, it hasn't started, or the person can't be
 * added.
 */
export async function setAttendance(
  sql: Db,
  args: { sessionId: string; hostId: string; profileId: string; attended: boolean },
): Promise<boolean> {
  const { sessionId, hostId, profileId, attended } = args;
  if (!UUID.test(sessionId) || !UUID.test(profileId)) return false;
  const [session] = await sql<{ editionId: number }[]>`
    select s.edition_id::int as "editionId" from public.sessions s
    where s.id = ${sessionId} and s.published and now() >= s.starts_at - interval '15 minutes'
      and exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${hostId})
  `;
  if (!session) return false;
  if (!attended) {
    await sql`delete from public.session_attendance where session_id = ${sessionId} and profile_id = ${profileId}`;
    return true;
  }
  const added = await sql`
    insert into public.session_attendance (session_id, profile_id, marked_by)
    select ${sessionId}, p.id, ${hostId} from public.profiles p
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
