/**
 * Urgent tasks (docs/feature-admin-console.md → Tasks): incident reports, reported posts and
 * co-creation requests, read from their own tables, so addressing one or checking it off is what
 * completes it. For admins only, which callers check.
 */
import { countWaitingSuggestions } from "~/lib/co-creation.server";
import type { Db } from "~/lib/db.server";
import { countOpenIncidents } from "~/lib/incidents.server";
import { countOpenReports } from "~/lib/reports.server";

export type UrgentTask = {
  key: string;
  title: string;
  to: string;
  /** Where a reported post is marked as addressed, when `to` is the post itself. */
  addressAt?: string;
  detail: string | null;
  at: Date;
  doneAt: Date | null;
  doneBy: string | null;
};

/**
 * The urgent tasks, open ones newest first, and done ones by when they were done. Nothing here says
 * there's an incident report hidden from the viewer, or a report of their own post or comment.
 */
export async function listUrgent(db: Db, viewer: string, editionId: number | null): Promise<{ open: UrgentTask[]; done: UrgentTask[] }> {
  const [incidents, reports, requests] = await Promise.all([
    db<{ id: string; reporter: string; at: Date; doneAt: Date | null; doneBy: string | null }[]>`
      select id, reporter_name as reporter, created_at as at, addressed_at as "doneAt", addressed_by_name as "doneBy"
      from public.incident_reports where not (${viewer}::uuid = any(hidden_from))
    `,
    db<{ id: string; kind: string; subject: string; reporter: string; postId: string | null; commentId: string | null; at: Date; doneAt: Date | null; doneBy: string | null }[]>`
      select id, kind, subject_name as subject, reporter_name as reporter, post_id as "postId", comment_id as "commentId",
             created_at as at, addressed_at as "doneAt", addressed_by_name as "doneBy"
      from public.community_reports where subject_id is distinct from ${viewer}::uuid
    `,
    db<{ id: string; name: string | null; body: string; at: Date; doneAt: Date | null; doneBy: string | null }[]>`
      select c.id, nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, left(c.body, 200) as body, c.created_at as at,
             c.discussed_at as "doneAt", nullif(trim(concat_ws(' ', a.first_name, a.last_name)), '') as "doneBy"
      from public.co_creation_submissions c
      left join public.profiles p on p.id = c.profile_id left join public.profiles a on a.id = c.discussed_by
      where c.edition_id = ${editionId}
    `,
  ]);
  const tasks: UrgentTask[] = [
    ...incidents.map((r) => ({
      key: `incident-${r.id}`,
      title: `Address ${r.reporter}'s incident report`,
      to: `/admin/incidents#incident-${r.id}`,
      detail: null,
      at: r.at,
      doneAt: r.doneAt,
      doneBy: r.doneBy,
    })),
    ...reports.map((r) => {
      const record = `/admin/reports#report-${r.id}`;
      const there = r.postId && (r.kind === "post" || r.commentId);
      return {
        key: `report-${r.id}`,
        // Whoever wrote it, not whoever reported it.
        title: `Address ${r.subject}'s reported ${r.kind}`,
        to: there ? `/members/community?post=${r.postId}${r.commentId ? `#comment-${r.commentId}` : ""}` : record,
        ...(there && { addressAt: record }),
        detail: `Reported by ${r.reporter}${there ? "" : `. The ${r.kind} has been deleted, so this opens the report.`}`,
        at: r.at,
        doneAt: r.doneAt,
        doneBy: r.doneBy,
      };
    }),
    ...requests.map((r) => ({
      key: `request-${r.id}`,
      title: `Discuss ${r.name ?? "a member"}'s co-creation request at the next co-creation meeting`,
      to: `/admin/co-creation#suggestion-${r.id}`,
      detail: r.body,
      at: r.at,
      doneAt: r.doneAt,
      doneBy: r.doneBy,
    })),
  ];
  const newest = (key: "at" | "doneAt") => (a: UrgentTask, b: UrgentTask) => b[key]!.getTime() - a[key]!.getTime();
  return {
    open: tasks.filter((t) => !t.doneAt).sort(newest("at")),
    done: tasks.filter((t) => t.doneAt).sort(newest("doneAt")),
  };
}

/** How many urgent tasks the viewer can act on, for the menu. */
export async function countUrgent(db: Db, viewer: string, editionId: number | null): Promise<number> {
  const counts = await Promise.all([
    countOpenIncidents(db, viewer),
    countOpenReports(db, viewer),
    editionId === null ? 0 : countWaitingSuggestions(db, editionId),
  ]);
  return counts.reduce((sum, n) => sum + n, 0);
}
