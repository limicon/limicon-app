import type { Db } from "~/lib/db.server";
import { isCurrentMember } from "~/lib/profiles.server";
import type { Attendee } from "~/lib/rsvps";
import { isUuid } from "~/lib/uuid";

/** A member's place at a session: an RSVP, or hosting it, which counts as going without one. */
export type Attendance = "registered" | "hosting";

/** What happened when a member asked to RSVP. */
export type RsvpOutcome = Attendance | "not-found";

/** A session's RSVPs as one member sees them. */
export type RsvpSummary = { registered: number; mine: Attendance | null };

/**
 * RSVPs a member to a published session that hasn't finished (CAL-5). Sessions have no limit on
 * places. The session's row is locked, so it can't come off the calendar partway. RSVPing again
 * changes nothing. Hosts and co-hosts are already going, so they get "hosting" and no RSVP.
 */
export async function rsvp(sql: Db, args: { sessionId: string; userId: string }): Promise<RsvpOutcome> {
  const { sessionId, userId } = args;
  if (!isUuid(sessionId)) return "not-found";
  return (await sql.begin(async (tx) => {
    const [session] = await tx`
      select 1 from public.sessions
      where id = ${sessionId} and published and ends_at > now()
      for share
    `;
    if (!session) return "not-found";

    const [host] = await tx`
      select 1 from public.session_hosts where session_id = ${sessionId} and profile_id = ${userId}
    `;
    if (host) return "hosting";

    await tx`
      insert into public.session_rsvps (session_id, profile_id, status)
      values (${sessionId}, ${userId}, 'registered')
      on conflict do nothing
    `;
    return "registered";
  })) as RsvpOutcome;
}

/** Cancels a member's RSVP. */
export async function cancelRsvp(sql: Db, args: { sessionId: string; userId: string }) {
  const { sessionId, userId } = args;
  if (!isUuid(sessionId)) return;
  await sql`delete from public.session_rsvps where session_id = ${sessionId} and profile_id = ${userId}`;
}

/** Counts a session's RSVPs, and finds the member's own. */
export async function getRsvpSummary(sql: Db, sessionId: string, userId: string): Promise<RsvpSummary> {
  if (!isUuid(sessionId)) return { registered: 0, mine: null };
  const [row] = await sql<RsvpSummary[]>`
    select
      (select count(*)::int from public.session_rsvps r where r.session_id = s.id) as registered,
      case
        when exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${userId}) then 'hosting'
        else (select r.status from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${userId})
      end as mine
    from public.sessions s
    where s.id = ${sessionId}
  `;
  return row ?? { registered: 0, mine: null };
}

/** Whether the member hosts or co-hosts the session. */
async function isHost(sql: Db, sessionId: string, userId: string): Promise<boolean> {
  if (!isUuid(sessionId)) return false;
  const rows = await sql`select 1 from public.session_hosts where session_id = ${sessionId} and profile_id = ${userId}`;
  return rows.length > 0;
}

/**
 * Everyone who RSVPed to a session, earliest first, then anyone who came without an RSVP, for
 * its hosts and co-hosts; null for anyone else. Never includes emails.
 */
export async function listAttendees(sql: Db, args: { sessionId: string; userId: string }): Promise<Attendee[] | null> {
  const { sessionId, userId } = args;
  if (!(await isHost(sql, sessionId, userId))) return null;
  return sql<Attendee[]>`
    select p.id, coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'A Limicon member') as name,
           r.status, a.profile_id is not null as attended, (${sql.unsafe(isCurrentMember("p"))}) as "hasProfile"
    from (select * from public.session_rsvps where session_id = ${sessionId}) r
    full join (select * from public.session_attendance where session_id = ${sessionId}) a on a.profile_id = r.profile_id
    join public.profiles p on p.id = coalesce(r.profile_id, a.profile_id)
    order by r.created_at nulls last, a.joined_at, name
  `;
}

/**
 * The sign-in emails of the members going to a session, for its hosts and co-hosts to write to;
 * null for anyone else. Leaves out deactivated accounts.
 */
export async function listAttendeeEmails(sql: Db, args: { sessionId: string; userId: string }): Promise<string[] | null> {
  const { sessionId, userId } = args;
  if (!(await isHost(sql, sessionId, userId))) return null;
  const rows = await sql<{ email: string }[]>`
    select u.email
    from public.session_rsvps r
    join public.profiles p on p.id = r.profile_id
    join auth.users u on u.id = p.id
    where r.session_id = ${sessionId} and p.deactivated_at is null and u.email <> ''
    order by r.created_at, u.email
  `;
  return rows.map((row) => row.email);
}
