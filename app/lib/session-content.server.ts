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
 * only" shares it only with its hosts and the people who came. Admins aren't an exception: the
 * privacy setting holds for them too. Online, coming means joining through the app's Join link
 * or being ticked off by a host. In person there's no link, so a registered RSVP counts too. `s`
 * is the session row.
 */
function recordingVisible(sql: Db, viewerId: string) {
  return sql`(
    s.privacy <> 'participants'
    or exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${viewerId})
    or exists (select 1 from public.session_attendance a where a.session_id = s.id and a.profile_id = ${viewerId})
    or (
      'in_person' = any (s.session_types)
      and exists (select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${viewerId} and r.status = 'registered')
    )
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
  submittedAt: Date;
  recordingLinkAddedAt: Date | null;
};

/** Every host's submitted content for the edition's published sessions that have ended, earliest submitted first. */
export async function listSharedContent(sql: Db, editionId: number, viewerId: string): Promise<SharedContent[]> {
  return await sql<SharedContent[]>`
    select c.session_id as "sessionId", c.files, c.recording_link as "recordingLink", c.recording_files as "recordingFiles",
      ${recordingVisible(sql, viewerId)} as "recordingVisible", c.submitted_at as "submittedAt",
      c.recording_link_added_at as "recordingLinkAddedAt"
    from public.session_content c join public.sessions s on s.id = c.session_id
    where s.edition_id = ${editionId} and s.published and s.ends_at <= now()
    order by c.submitted_at
  `;
}

/**
 * Whether a submitted form shares this file with the viewer. Files in drafts, or removed from a
 * form, are for their uploader and admins only, which the serving route checks itself.
 */
export async function contentFileShared(sql: Db, key: string, viewerId: string) {
  const [row] = await sql<{ ok: boolean }[]>`
    select exists (
      select 1 from public.session_content c join public.sessions s on s.id = c.session_id
      where s.published and (
        exists (select 1 from jsonb_array_elements(c.files) f where f->>'key' = ${key})
        or (
          exists (select 1 from jsonb_array_elements(c.recording_files) f where f->>'key' = ${key})
          and ${recordingVisible(sql, viewerId)}
        )
      )
    ) as ok
  `;
  return row?.ok ?? false;
}

/**
 * Whether the file is a recording, submitted or in a draft, of a "Session participants only"
 * session the viewer didn't come to or host. Admins may open other content files, such as drafts'
 * and removed ones, but not these.
 */
export async function recordingWithheld(sql: Db, key: string, viewerId: string) {
  const [row] = await sql<{ withheld: boolean }[]>`
    select exists (
      select 1 from public.sessions s
      where s.privacy = 'participants' and not ${recordingVisible(sql, viewerId)} and (
        exists (
          select 1 from public.session_content c, jsonb_array_elements(c.recording_files) f
          where c.session_id = s.id and f->>'key' = ${key}
        )
        or exists (
          select 1 from public.feedback_drafts d, jsonb_array_elements(coalesce(d.answers->'recordingFiles', '[]')) f
          where d.kind = 'content' and d.session_id = s.id and f->>'key' = ${key}
        )
      )
    ) as withheld
  `;
  return row?.withheld ?? false;
}

/** How far a member got in a recording. */
export type Progress = { position: number; duration: number | null; finished: boolean };

/** The viewer's place in each recording they've started, by content key. */
export async function listProgress(sql: Db, viewerId: string): Promise<Record<string, Progress>> {
  const rows = await sql<({ key: string } & Progress)[]>`
    select content_key as key, position_seconds as position, duration_seconds as duration, finished
    from public.content_progress where profile_id = ${viewerId}
  `;
  return Object.fromEntries(rows.map(({ key, ...progress }) => [key, progress]));
}

/** Saves the viewer's place in a recording, replacing the last one. */
export async function saveProgress(sql: Db, viewerId: string, key: string, progress: Progress) {
  await sql`
    insert into public.content_progress (profile_id, content_key, position_seconds, duration_seconds, finished)
    values (${viewerId}, ${key}, ${progress.position}, ${progress.duration}, ${progress.finished})
    on conflict (profile_id, content_key) do update set
      position_seconds = excluded.position_seconds, duration_seconds = excluded.duration_seconds,
      finished = excluded.finished, updated_at = now()
  `;
}
