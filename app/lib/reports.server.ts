/**
 * Reports that a Community post or comment breaks the Code of Conduct (docs/feature-community.md →
 * Reports). Any member reports; only admins read and address reports, which callers check. An admin
 * never sees a report of their own post or comment, and can't address it.
 */
import { queueAlert } from "~/lib/admin-alerts.server";
import { notifyAdmins } from "~/lib/community.server";
import type { Db } from "~/lib/db.server";

/** A person's name for the record, or their email when they haven't given one. */
const recordName = (profile: string, user: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${profile}.first_name, ${profile}.last_name)), ''), ${user}.email, 'A member')`;

export type ReportKind = "comment" | "post";

/**
 * Records a member's report of someone else's post or comment, with a copy of it, and notifies
 * every other admin but the one it's about. `already` means they've reported this version of it; `missing` means it's
 * gone or is their own.
 */
export async function sendReport(
  sql: Db,
  args: { kind: ReportKind; id: string; reporterId: string },
): Promise<"reported" | "already" | "missing"> {
  return sql.begin(async (tx) => {
    const isPost = args.kind === "post";
    // Holds it still, so the copy and its earlier versions belong together.
    const [found] = isPost
      ? await tx`select id from public.community_posts where id = ${args.id} and author_id <> ${args.reporterId} for update`
      : await tx`select id from public.community_comments where id = ${args.id} and author_id <> ${args.reporterId} for update`;
    if (!found) return "missing";
    // Comments keep their earlier versions; a post's earlier text is in its logged edits.
    const item = isPost
      ? tx`
          select null::uuid as comment_id, p.id as post_id, p.author_id, p.body, p.image_key, coalesce(p.edited_at, p.created_at) as written_at,
                 (select jsonb_agg(jsonb_build_object(
                           'body', l.old_row ->> 'body', 'writtenAt', coalesce(l.old_row ->> 'edited_at', l.old_row ->> 'created_at')
                         ) order by l.id desc)
                  from public.change_log l
                  where l.table_name = 'community_posts' and l.row_id = p.id::text and l.action = 'update'
                    and l.old_row ->> 'body' <> l.new_row ->> 'body') as earlier
          from public.community_posts p where p.id = ${args.id}`
      : tx`
          select c.id as comment_id, c.post_id, c.author_id, c.body, c.image_key, coalesce(c.edited_at, c.created_at) as written_at,
                 (select jsonb_agg(jsonb_build_object('body', v.body, 'imageKey', v.image_key, 'writtenAt', v.written_at) order by v.written_at desc, v.id desc)
                  from public.community_comment_versions v where v.comment_id = c.id) as earlier
          from public.community_comments c where c.id = ${args.id}`;
    const [report] = await tx<{ id: string; subjectId: string }[]>`
      insert into public.community_reports
        (kind, comment_id, post_id, body, image_key, written_at, earlier_versions, subject_id, subject_name, reporter_id, reporter_name)
      select ${args.kind}, item.comment_id, item.post_id, item.body, item.image_key, item.written_at, coalesce(item.earlier, '[]'),
             s.id, ${tx.unsafe(recordName("s", "su"))}, r.id, ${tx.unsafe(recordName("r", "ru"))}
      from (${item}) item
      join public.profiles s on s.id = item.author_id
      join auth.users su on su.id = s.id
      join public.profiles r on r.id = ${args.reporterId}
      join auth.users ru on ru.id = r.id
      on conflict do nothing
      returning id, subject_id as "subjectId"
    `;
    if (!report) return "already";
    await notifyAdmins(tx as unknown as Db, { actorId: args.reporterId, kind: "report", id: report.id, except: [report.subjectId] });
    // Sending it checks again that the report isn't about them.
    await queueAlert(tx as unknown as Db, "report_new", { event: report.id, actor: args.reporterId, reportId: report.id });
    return "reported";
  }) as Promise<"reported" | "already" | "missing">;
}

export type Report = {
  id: string;
  kind: ReportKind;
  /** Null for a post, and once the comment is deleted. */
  commentId: string | null;
  /** The post, or the one the comment is on. Null once it's deleted. */
  postId: string | null;
  body: string;
  /** Its picture. */
  imageKey: string | null;
  writtenAt: Date;
  earlierVersions: { body: string; imageKey?: string | null; writtenAt: string }[];
  subjectId: string | null;
  subjectName: string;
  reporterName: string;
  createdAt: Date;
  addressedAt: Date | null;
  addressedByName: string | null;
  howAddressed: string | null;
};

/** Every report ever made but those about `viewer`, newest first. */
export async function listReports(sql: Db, viewer: string): Promise<Report[]> {
  return sql<Report[]>`
    select id, kind, comment_id as "commentId", post_id as "postId", body, image_key as "imageKey",
           written_at as "writtenAt", earlier_versions as "earlierVersions",
           subject_id as "subjectId", subject_name as "subjectName", reporter_name as "reporterName",
           created_at as "createdAt", addressed_at as "addressedAt", addressed_by_name as "addressedByName",
           how_addressed as "howAddressed"
    from public.community_reports
    where subject_id is distinct from ${viewer}::uuid
    order by created_at desc, id
  `;
}

/** How many reports nobody has addressed yet, leaving out any about `viewer`. */
export async function countOpenReports(sql: Db, viewer: string, since: Date | null = null): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.community_reports
    where addressed_at is null and subject_id is distinct from ${viewer}::uuid and (${since}::timestamptz is null or created_at > ${since})
  `;
  return row!.count;
}

/** Checks a report off. Returns false when it isn't there, is about the admin, or another admin already addressed it. */
export async function addressReport(sql: Db, args: { reportId: string; adminId: string; how: string }): Promise<boolean> {
  const rows = await sql`
    update public.community_reports r
    set addressed_at = now(), addressed_by = a.id, addressed_by_name = ${sql.unsafe(recordName("a", "au"))}, how_addressed = ${args.how}
    from public.profiles a join auth.users au on au.id = a.id
    where r.id = ${args.reportId} and r.addressed_at is null and a.id = ${args.adminId}
      and r.subject_id is distinct from a.id
    returning r.id
  `;
  return rows.length > 0;
}
