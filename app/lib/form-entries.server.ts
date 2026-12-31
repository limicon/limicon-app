/** How many of each form people have sent, for Admin → Forms (app/lib/form-entries.ts). */
import { REPORTED_POSTS } from "~/lib/form-entries";
import type { Db } from "~/lib/db.server";
import { countSubmissions } from "~/lib/feedback.server";
import type { FormId } from "~/lib/form-wording";
import { countContactLetters } from "~/lib/inbox.server";
import { countStitchApplications } from "~/lib/stitchfest.server";

/**
 * Every built-in form's total, and Reported posts', as its own page lists them: an incident report
 * hidden from the viewer, or a report about them, isn't counted. Callers show each number only to people who may open it.
 */
export async function countFormTotals(db: Db, viewer: string, editionId: number | null): Promise<Record<FormId | typeof REPORTED_POSTS, number>> {
  const [[row], feedback, stitches, contact] = await Promise.all([
    db<{ sessions: number; incidents: number; reports: number; requests: number }[]>`
      select (select count(*)::int from public.sessions where edition_id = ${editionId}) as sessions,
             (select count(*)::int from public.incident_reports where not (${viewer}::uuid = any(hidden_from))) as incidents,
             (select count(*)::int from public.community_reports where subject_id is distinct from ${viewer}::uuid) as reports,
             (select count(*)::int from public.co_creation_submissions where edition_id = ${editionId}) as requests
    `,
    editionId === null ? { host: 0, harvest: 0, content: 0 } : countSubmissions(db, editionId),
    editionId === null ? { total: 0 } : countStitchApplications(db, editionId),
    countContactLetters(db, viewer),
  ]);
  return {
    "host-session": row!.sessions,
    "host-feedback": feedback.host,
    harvest: feedback.harvest,
    "session-content": feedback.content,
    incident: row!.incidents,
    stitchfest: stitches.total,
    "co-creation": row!.requests,
    contact,
    [REPORTED_POSTS]: row!.reports,
  };
}
