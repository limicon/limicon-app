/**
 * Reading what hosts shared with Submit your session content, for the Content page and the route
 * that serves its files (docs/feature-content.md). Saving is in app/lib/feedback.server.ts, with
 * the other forms after a session.
 */
import type { Db } from "~/lib/db.server";
import type { ContentFile, RecordingFile } from "~/lib/session-content";

/** Whether the member hosts or co-hosts a published session of the edition that has ended, and so may upload. */
export async function hostsEndedSession(sql: Db, userId: string, editionId: number) {
  const [row] = await sql<{ ok: boolean }[]>`
    select exists (
      select 1 from public.sessions s join public.session_hosts h on h.session_id = s.id
      where h.profile_id = ${userId} and s.edition_id = ${editionId} and s.published and s.ends_at <= now()
    ) as ok
  `;
  return row?.ok ?? false;
}

/**
 * Whether a recording can be seen by the viewer. A session submitted as "Session participants
 * only" shares it only with its hosts and the members registered for it, and admins. `s` is the
 * session row.
 */
function recordingVisible(sql: Db, viewerId: string, isAdmin: boolean) {
  return sql`(
    s.privacy <> 'participants' or ${isAdmin}
    or exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${viewerId})
    or exists (select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${viewerId} and r.status = 'registered')
  )`;
}

/** One host's submitted content for a session. */
export type SharedContent = {
  sessionId: string;
  files: ContentFile[];
  recordingLink: string | null;
  recordingFiles: RecordingFile[];
  /** False when the recording is for the session's participants only and the viewer isn't one. */
  recordingVisible: boolean;
};

/** Every host's submitted content for the edition's published sessions that have ended, earliest submitted first. */
export async function listSharedContent(sql: Db, editionId: number, viewerId: string, isAdmin: boolean): Promise<SharedContent[]> {
  return await sql<SharedContent[]>`
    select c.session_id as "sessionId", c.files, c.recording_link as "recordingLink", c.recording_files as "recordingFiles",
      ${recordingVisible(sql, viewerId, isAdmin)} as "recordingVisible"
    from public.session_content c join public.sessions s on s.id = c.session_id
    where s.edition_id = ${editionId} and s.published and s.ends_at <= now()
    order by c.submitted_at
  `;
}

/**
 * Whether a submitted form shares this file with the viewer. Files in drafts, or removed from a
 * form, are for their uploader and admins only, which the serving route checks itself.
 */
export async function contentFileShared(sql: Db, key: string, viewerId: string, isAdmin: boolean) {
  const [row] = await sql<{ ok: boolean }[]>`
    select exists (
      select 1 from public.session_content c join public.sessions s on s.id = c.session_id
      where s.published and (
        exists (select 1 from jsonb_array_elements(c.files) f where f->>'key' = ${key})
        or (
          exists (select 1 from jsonb_array_elements(c.recording_files) f where f->>'key' = ${key})
          and ${recordingVisible(sql, viewerId, isAdmin)}
        )
      )
    ) as ok
  `;
  return row?.ok ?? false;
}
