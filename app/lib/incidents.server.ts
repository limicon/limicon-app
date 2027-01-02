/**
 * Incident reports (docs/feature-incident-reports.md). Any member sends one; only admins read and
 * address them, which callers check. A private report is hidden from everyone it tags, and any
 * report from the admins tagged in a Tag admins question, so every read here takes the admin
 * reading it.
 */
import { queueAlert } from "~/lib/admin-alerts.server";
import { holdsAdminRole, notifyAdmins, resolveMentions } from "~/lib/community.server";
import type { Db } from "~/lib/db.server";
import { storedAnswers, type Taggable } from "~/lib/form-builder";
import { TAG_FIELDS, type IncidentAnswers, type IncidentTags } from "~/lib/incidents";
import type { Mention } from "~/lib/mentions";

/**
 * The members each names answer tags: the ids the form posted as `<answer>Mention`, kept only for
 * current members whose "@Name" is still in that answer. `lost` lists the answers where someone
 * posted wasn't kept, such as a member who changed their name while the report was being written.
 */
export async function readIncidentTags(sql: Db, value: IncidentAnswers, form: FormData): Promise<{ tags: IncidentTags; lost: string[] }> {
  const lost: string[] = [];
  const tags = await Promise.all(
    TAG_FIELDS.map(async ({ answer }) => {
      const text = value[answer];
      if (!text) return [] as Mention[];
      const posted = new Set(form.getAll(`${answer}Mention`).map(String));
      const kept = await resolveMentions(sql, text, [...posted], false);
      if (kept.length < posted.size) lost.push(answer);
      return kept;
    }),
  );
  return { tags: Object.fromEntries(TAG_FIELDS.map(({ tags: field }, i) => [field, tags[i]!])) as IncidentTags, lost };
}


/**
 * The admins members can tag in a Tag admins question: everyone with the Admin role now. Members
 * find them by name, so an admin who hasn't given one isn't listed.
 */
export async function listTaggableAdmins(sql: Db): Promise<Taggable[]> {
  return sql<Taggable[]>`
    select id, name from (
      select p.id::text as id, trim(concat_ws(' ', p.first_name, p.last_name)) as name
      from public.profiles p
      where p.deactivated_at is null and ${sql.unsafe(holdsAdminRole("p"))}
    ) admins
    where name <> ''
    order by lower(name)
  `;
}

/** A person's name for the record, or their email when they haven't given one. */
const recordName = (profile: string, user: string) =>
  `coalesce(nullif(trim(concat_ws(' ', ${profile}.first_name, ${profile}.last_name)), ''), ${user}.email, 'A member')`;

/**
 * Records a member's report with their name and email, and notifies every other admin. The
 * notification holds none of the report's answers. Queues the email to team@limicon.org
 * (app/lib/email-outbox.server.ts). Returns the report's id.
 */
export async function submitIncident(sql: Db, reporterId: string, v: IncidentAnswers): Promise<string> {
  return sql.begin(async (tx) => {
    const [report] = await tx<{ id: string }[]>`
      insert into public.incident_reports (
        reporter_id, reporter_name, reporter_email, contact_by, phone, occurred_on, occurred_time, occurred_zone,
        place, place_other, place_details, types, types_other, affected, affected_roles, affected_names,
        others_roles, others_names, witnesses, description, lead_up, asked_to_stop, action_taken, evidence,
        resolution_attempted, resolved, preferences, comments, added_answers,
        affected_mentions, others_mentions, witness_mentions, private, hidden_from
      )
      select p.id, ${tx.unsafe(recordName("p", "u"))}, u.email, ${v.contactBy}, ${v.phone},
             ${v.occurredOn}::text::date, ${v.occurredTime}::text::time, ${v.occurredZone},
             ${v.place}, ${v.placeOther}, ${v.placeDetails}, ${v.types}::text[], ${v.typesOther},
             ${v.affected}, ${v.affectedRoles}::text[], ${v.affectedNames},
             ${v.othersRoles}::text[], ${v.othersNames}, ${v.witnesses}, ${v.description}, ${v.leadUp},
             ${v.askedToStop}, ${v.actionTaken}, ${v.evidence}, ${v.resolutionAttempted}, ${v.resolved},
             ${v.preferences}::text[], ${v.comments}, ${tx.json((v.added ?? []) as never)},
             ${tx.json(v.affectedMentions as never)}, ${tx.json(v.othersMentions as never)}, ${tx.json(v.witnessMentions as never)},
             ${v.private}, ${v.hiddenFrom}::uuid[]
      from public.profiles p join auth.users u on u.id = p.id
      where p.id = ${reporterId}
      returning id
    `;
    if (!report) throw new Error("The reporter has no profile");
    await notifyAdmins(tx as unknown as Db, { actorId: reporterId, kind: "incident", id: report.id, except: v.hiddenFrom });
    await tx`
      insert into public.email_outbox (automation, incident_id, dedupe) values ('incident_report', ${report.id}, 'incident:' || ${report.id})
    `;
    // Sending it checks again that the report isn't hidden from them.
    await queueAlert(tx as unknown as Db, "incident_new", { event: report.id, actor: reporterId, incidentId: report.id });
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

/** The columns of an Incident. */
const incidentColumns = (sql: Db) => sql`
  id, reporter_id as "reporterId", reporter_name as "reporterName", reporter_email as "reporterEmail",
  contact_by as "contactBy", phone,
  to_char(occurred_on, 'YYYY-MM-DD') as "occurredOn", to_char(occurred_time, 'HH24:MI') as "occurredTime",
  occurred_zone as "occurredZone", place, place_other as "placeOther", place_details as "placeDetails",
  types, types_other as "typesOther", affected, affected_roles as "affectedRoles",
  affected_names as "affectedNames", others_roles as "othersRoles", others_names as "othersNames",
  witnesses, description, lead_up as "leadUp", asked_to_stop as "askedToStop",
  action_taken as "actionTaken", evidence, resolution_attempted as "resolutionAttempted", resolved,
  preferences, comments, added_answers as added, created_at as "createdAt", addressed_at as "addressedAt",
  addressed_by_name as "addressedByName", how_addressed as "howAddressed",
  affected_mentions as "affectedMentions", others_mentions as "othersMentions",
  witness_mentions as "witnessMentions", private, hidden_from::text[] as "hiddenFrom"
`;

/** Every incident report `viewer` may read, newest first. */
export async function listIncidents(sql: Db, viewer: string): Promise<Incident[]> {
  const rows = await sql<Incident[]>`
    select ${incidentColumns(sql)}
    from public.incident_reports i
    where not (${viewer}::uuid = any(i.hidden_from))
    order by created_at desc, id
  `;
  return rows.map((row) => ({ ...row, added: storedAnswers(row.added) }));
}

/**
 * One report, for the email that tells team@limicon.org about it. Its sender checks `hiddenFrom`
 * before putting any of it in the email, since admins it's hidden from may read team@.
 */
export async function getIncident(sql: Db, id: string): Promise<Incident | null> {
  const [row] = await sql<Incident[]>`select ${incidentColumns(sql)} from public.incident_reports where id = ${id}`;
  return row ? { ...row, added: storedAnswers(row.added) } : null;
}

/**
 * Whether team@limicon.org may be told a report came in. Every admin can open team@, so a report the
 * reporter asked to hide (`private`) from someone with a role isn't mentioned there. It still is when
 * no other admin is left to hear of it on the bell, so no report goes unseen.
 */
export async function mayTellTeam(sql: Db, id: string): Promise<boolean> {
  const [row] = await sql<{ may: boolean }[]>`
    select not (
      i.private
      and exists (select 1 from public.admin_permissions h where h.profile_id = any(i.hidden_from))
      and exists (
        select 1 from public.profiles p
        where p.deactivated_at is null and p.id is distinct from i.reporter_id and not (p.id = any(i.hidden_from))
          and ${sql.unsafe(holdsAdminRole("p"))}
      )
    ) as may
    from public.incident_reports i where i.id = ${id}
  `;
  return row?.may ?? false;
}

/** How many incident reports `viewer` may read that nobody has addressed yet. */
export async function countOpenIncidents(sql: Db, viewer: string, since: Date | null = null): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from public.incident_reports i where addressed_at is null and not (${viewer}::uuid = any(i.hidden_from))
      and (${since}::timestamptz is null or i.created_at > ${since})
  `;
  return row!.count;
}

/**
 * Checks a report off. Returns false when it isn't there, is hidden from the admin, tags them
 * (`isTaggedIn`), or another admin already addressed it.
 */
export async function addressIncident(sql: Db, args: { incidentId: string; adminId: string; how: string }): Promise<boolean> {
  const rows = await sql`
    update public.incident_reports i
    set addressed_at = now(), addressed_by = a.id, addressed_by_name = ${sql.unsafe(recordName("a", "au"))}, how_addressed = ${args.how}
    from public.profiles a join auth.users au on au.id = a.id
    where i.id = ${args.incidentId} and i.addressed_at is null and a.id = ${args.adminId}
      and not (a.id = any(i.hidden_from))
      and not ((i.affected_mentions || i.others_mentions || i.witness_mentions) @> jsonb_build_array(jsonb_build_object('id', a.id::text)))
    returning i.id
  `;
  return rows.length > 0;
}
