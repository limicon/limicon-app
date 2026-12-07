/**
 * Incident reports (docs/feature-incident-reports.md). Any member sends one; only admins read and
 * address them, which callers check.
 */
import { holdsAdminRole } from "~/lib/community.server";
import type { Db } from "~/lib/db.server";
import { storedAnswers } from "~/lib/form-builder";
import type { IncidentAnswers } from "~/lib/incidents";

/** A person's name for the record, or their email when they haven't given one. */
const recordName = (profile: string, user: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${profile}.first_name, ${profile}.last_name)), ''), ${user}.email, 'A member')`;

/**
 * Records a member's report with their name and email, and notifies every other admin. The
 * notification holds none of the report's answers. Returns the report's id.
 */
export async function submitIncident(sql: Db, reporterId: string, v: IncidentAnswers): Promise<string> {
  return sql.begin(async (tx) => {
    const [report] = await tx<{ id: string }[]>`
      insert into public.incident_reports (
        reporter_id, reporter_name, reporter_email, contact_by, phone, occurred_on, occurred_time, occurred_zone,
        place, place_other, place_details, types, types_other, affected, affected_roles, affected_names,
        others_roles, others_names, witnesses, description, lead_up, asked_to_stop, action_taken, evidence,
        resolution_attempted, resolved, preferences, comments, added_answers
      )
      select p.id, ${tx.unsafe(recordName("p", "u"))}, u.email, ${v.contactBy}, ${v.phone},
             ${v.occurredOn}::text::date, ${v.occurredTime}::text::time, ${v.occurredZone},
             ${v.place}, ${v.placeOther}, ${v.placeDetails}, ${v.types}::text[], ${v.typesOther},
             ${v.affected}, ${v.affectedRoles}::text[], ${v.affectedNames},
             ${v.othersRoles}::text[], ${v.othersNames}, ${v.witnesses}, ${v.description}, ${v.leadUp},
             ${v.askedToStop}, ${v.actionTaken}, ${v.evidence}, ${v.resolutionAttempted}, ${v.resolved},
             ${v.preferences}::text[], ${v.comments}, ${tx.json((v.added ?? []) as never)}
      from public.profiles p join auth.users u on u.id = p.id
      where p.id = ${reporterId}
      returning id
    `;
    if (!report) throw new Error("The reporter has no profile");
    await tx`
      insert into public.notifications (recipient_id, actor_id, kind, incident_id)
      select p.id, ${reporterId}, 'incident', ${report.id}
      from public.profiles p
      where p.id <> ${reporterId} and p.deactivated_at is null and ${tx.unsafe(holdsAdminRole("p"))}
    `;
    return report.id;
  }) as Promise<string>;
}

export type Incident = IncidentAnswers & {
  id: string;
  /** Null once the reporter's account is deleted. */
  reporterId: string | null;
  reporterName: string;
  reporterEmail: string | null;
  createdAt: Date;
  addressedAt: Date | null;
  addressedByName: string | null;
  howAddressed: string | null;
};

/** Every incident report ever made, newest first. */
export async function listIncidents(sql: Db): Promise<Incident[]> {
  const rows = await sql<Incident[]>`
    select id, reporter_id as "reporterId", reporter_name as "reporterName", reporter_email as "reporterEmail",
           contact_by as "contactBy", phone,
           to_char(occurred_on, 'YYYY-MM-DD') as "occurredOn", to_char(occurred_time, 'HH24:MI') as "occurredTime",
           occurred_zone as "occurredZone", place, place_other as "placeOther", place_details as "placeDetails",
           types, types_other as "typesOther", affected, affected_roles as "affectedRoles",
           affected_names as "affectedNames", others_roles as "othersRoles", others_names as "othersNames",
           witnesses, description, lead_up as "leadUp", asked_to_stop as "askedToStop",
           action_taken as "actionTaken", evidence, resolution_attempted as "resolutionAttempted", resolved,
           preferences, comments, added_answers as added, created_at as "createdAt", addressed_at as "addressedAt",
           addressed_by_name as "addressedByName", how_addressed as "howAddressed"
    from public.incident_reports
    order by created_at desc, id
  `;
  return rows.map((row) => ({ ...row, added: storedAnswers(row.added) }));
}

/** How many incident reports nobody has addressed yet. */
export async function countOpenIncidents(sql: Db): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.incident_reports where addressed_at is null
  `;
  return row!.count;
}

/** Checks a report off. Returns false when it isn't there or another admin already addressed it. */
export async function addressIncident(sql: Db, args: { incidentId: string; adminId: string; how: string }): Promise<boolean> {
  const rows = await sql`
    update public.incident_reports i
    set addressed_at = now(), addressed_by = a.id, addressed_by_name = ${sql.unsafe(recordName("a", "au"))}, how_addressed = ${args.how}
    from public.profiles a join auth.users au on au.id = a.id
    where i.id = ${args.incidentId} and i.addressed_at is null and a.id = ${args.adminId}
    returning i.id
  `;
  return rows.length > 0;
}
