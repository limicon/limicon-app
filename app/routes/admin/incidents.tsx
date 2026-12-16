import type { ReactNode } from "react";
import { data, Form, Link, useNavigation } from "react-router";

import { Badge, card, formatWhen, inputClass, Notice, PageHeading, primaryButton } from "~/components/admin-ui";
import { MentionPieces } from "~/components/mention-text";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { checkAddressed, HOW_ADDRESSED_MAX } from "~/lib/community";
import { zoneName } from "~/lib/format-time";
import {
  AFFECTED_OPTIONS,
  CONTACT_OPTIONS,
  INCIDENT_QUESTIONS as Q,
  optionLabel,
  OTHERS_ROLE_OPTIONS,
  PLACE_OPTIONS,
  PREFERENCE_OPTIONS,
  ROLE_OPTIONS,
  STOP_OPTIONS,
  TYPE_OPTIONS,
  YES_NO_OPTIONS,
  type Option,
} from "~/lib/incidents";
import { addressIncident, listIncidents, type Incident } from "~/lib/incidents.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/incidents";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Incident reports · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  return { incidents: await listIncidents(services.db(), services.viewer!.userId) };
}

/** Marks an incident report addressed by the signed-in admin, with how. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const incidentId = form.get("incidentId");
  if (!isUuid(incidentId)) throw data("Not found", { status: 404 });
  const checked = checkAddressed(form);
  if (!checked.ok) return { ok: false as const, incidentId, problem: checked.problem };
  const saved = await addressIncident(services.db(), { incidentId, adminId: services.viewer!.userId, how: checked.how });
  if (!saved) return { ok: false as const, incidentId: null, problem: "Another admin already addressed that report. The record below shows who and how." };
  return { ok: true as const };
}

/** Date and time in Toronto, where Limicon is run, with the zone shown. */
const stamp = (at: Date | string) =>
  formatWhen(at, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto", timeZoneName: "short" });

/**
 * When it happened, as the reporter gave it: a day, and perhaps a time in their own zone. Null
 * when the form asked for neither.
 */
function occurred(incident: Incident) {
  if (!incident.occurredOn && !incident.occurredTime) return null;
  // Read and shown as UTC, so the day and time stay exactly as they were entered.
  const at = new Date(`${incident.occurredOn ?? "2000-01-01"}T${incident.occurredTime ?? "00:00"}:00Z`);
  const time = incident.occurredTime && `${formatWhen(at, { timeStyle: "short", timeZone: "UTC" })} (${zoneName(incident.occurredZone)})`;
  if (!incident.occurredOn) return time;
  const day = formatWhen(at, { dateStyle: "medium", timeZone: "UTC" });
  return time ? `${day}, ${time}` : day;
}

/** Incident reports: the ones to address, then the lasting record of them all. */
export default function AdminIncidents({ loaderData, actionData }: Route.ComponentProps) {
  const { incidents } = loaderData;
  const busy = useNavigation().state !== "idle";
  const open = incidents.filter((incident) => !incident.addressedAt);
  const addressed = incidents.filter((incident) => incident.addressedAt);
  const problem = actionData && !actionData.ok ? actionData : null;

  return (
    <>
      <PageHeading title="Incident reports">
        <p>
          Reports members sent with the Incident Report form, to address under the{" "}
          <a href="/conduct" target="_blank" rel="noopener" className="underline">
            Code of Conduct<span className="sr-only"> (opens in a new tab)</span>
          </a>
          . Only admins can see this page. A reporter can hide a report from the people they tagged, so an admin tagged in
          it won't see it here, on the bell or in the Archive. Before contacting anyone, check what the reporter would like
          to happen next.
        </p>
      </PageHeading>
      {actionData?.ok && <Notice>Marked as addressed, and added to the record.</Notice>}
      {problem && !problem.incidentId && <Notice tone="problem">{problem.problem}</Notice>}

      <section aria-labelledby="open-heading">
        <h2 id="open-heading" className="text-xl font-semibold">To address ({open.length})</h2>
        {open.length === 0 ? (
          <p className="mt-3">Nothing to address.</p>
        ) : (
          <ul className="mt-3 grid gap-4">
            {open.map((incident) => (
              <li key={incident.id} id={`incident-${incident.id}`} className={`${card} scroll-mt-4 target:border-[#B3261E] target:ring-2 target:ring-[#B3261E]`}>
                <p>
                  <Reporter incident={incident} /> sent this report{" "}
                  <span className="text-sm opacity-80">on {stamp(incident.createdAt)}</span>
                </p>
                <Hidden incident={incident} />
                <Answers incident={incident} />
                <Form method="post" className="mt-6 grid gap-3 border-t border-brand-e2e8e9 pt-4 dark:border-brand-24363b">
                  <input type="hidden" name="incidentId" value={incident.id} />
                  <div>
                    <label htmlFor={`how-${incident.id}`} className="block text-sm font-medium">How was it addressed?</label>
                    <textarea id={`how-${incident.id}`} name="how" rows={2} required maxLength={HOW_ADDRESSED_MAX} className={`${inputClass} mt-1`} />
                  </div>
                  <label className="flex items-center gap-2 font-medium">
                    <input type="checkbox" name="addressed" required className="size-4" />
                    This has been addressed
                  </label>
                  {problem?.incidentId === incident.id && (
                    <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem.problem}</p>
                  )}
                  <div>
                    <button type="submit" disabled={busy} className={primaryButton}>Save</button>
                  </div>
                </Form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="record-heading" className="mt-10">
        <h2 id="record-heading" className="text-xl font-semibold">Addressed ({addressed.length})</h2>
        <p className="mt-1 text-sm opacity-80">Newest first. Each report stays here even if an account is deleted.</p>
        {addressed.length === 0 ? (
          <p className="mt-3">None yet.</p>
        ) : (
          <ul className="mt-3 grid gap-4">
            {addressed.map((incident) => (
              <li key={incident.id} id={`incident-${incident.id}`} className={`${card} scroll-mt-4 target:border-brand-15383f target:ring-2 target:ring-brand-15383f dark:target:ring-brand-8cc7d3`}>
                <p>
                  <Reporter incident={incident} /> sent this report{" "}
                  <span className="text-sm opacity-80">on {stamp(incident.createdAt)}</span>{" "}
                  <Badge tone="green">Addressed</Badge>
                </p>
                <Hidden incident={incident} />
                <p className="mt-2 text-sm">
                  Addressed by <span className="font-semibold">{incident.addressedByName}</span> on {stamp(incident.addressedAt!)}
                </p>
                <p className="mt-1 break-words whitespace-pre-line">{incident.howAddressed}</p>
                <details className="mt-3">
                  <summary className="cursor-pointer font-medium">Read the report</summary>
                  <Answers incident={incident} />
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Who sent a report, linked to their page in the console while their account exists. */
function Reporter({ incident }: { incident: Incident }) {
  return incident.reporterId ? (
    <Link to={`/admin/users/${incident.reporterId}`} className="font-semibold underline">{incident.reporterName}</Link>
  ) : (
    <span className="font-semibold">{incident.reporterName}</span>
  );
}

/** Who a report is hidden from, by the names they were tagged with. */
function Hidden({ incident: i }: { incident: Incident }) {
  if (i.hiddenFrom.length === 0) return null;
  const tagged = [...i.affectedMentions, ...i.othersMentions, ...i.witnessMentions];
  const admins = (i.added ?? []).filter((a) => a.kind === "admins");
  const nameOf = (id: string) => {
    const member = tagged.find((m) => m.id === id);
    if (member) return member.name;
    const answer = admins.find((a) => a.value.includes(id));
    const names = Array.isArray(answer?.answer) ? answer.answer : [];
    return answer ? (names[answer.value.indexOf(id)] ?? "An admin") : "A member";
  };
  return (
    <p className="mt-2 text-sm">
      <Badge tone="amber">{i.private ? "Private" : "Hidden"}</Badge> Hidden from {i.hiddenFrom.map(nameOf).join(", ")}. Don't share it with them.
    </p>
  );
}

/**
 * Every question with its answer, what the reporter wants first. Unanswered ones are left out, as
 * are questions the form didn't ask because admins deleted them; answers sent before stay.
 */
function Answers({ incident: i }: { incident: Incident }) {
  const list = (options: readonly Option[], keys: string[], other: string | null = null) =>
    [...keys.map((key) => optionLabel(options, key)), ...(other ? [`Other: ${other}`] : [])];
  const one = (options: readonly Option[], key: string | null) => key && optionLabel(options, key);
  const contact =
    i.contactBy === "phone" ? `Phone: ${i.phone}` : i.contactBy === "email" && i.reporterEmail ? `Email: ${i.reporterEmail}` : one(CONTACT_OPTIONS, i.contactBy);
  const tagged = (body: string | null, mentions: Incident["affectedMentions"]) => body && <MentionPieces body={body} mentions={mentions} />;
  const rows: [string, ReactNode | string[]][] = [
    [Q.preferences, list(PREFERENCE_OPTIONS, i.preferences)],
    [Q.contactBy, contact && i.contactBy !== "email" && i.reporterEmail ? [contact, `Account email: ${i.reporterEmail}`] : contact],
    [Q.types, list(TYPE_OPTIONS, i.types, i.typesOther)],
    ["When did it happen?", occurred(i)],
    [Q.place, i.place === "other" ? `Other: ${i.placeOther}` : one(PLACE_OPTIONS, i.place)],
    [Q.placeDetails, i.placeDetails],
    [Q.affected, one(AFFECTED_OPTIONS, i.affected)],
    [Q.affectedNames, tagged(i.affectedNames, i.affectedMentions)],
    [Q.affectedRoles, list(ROLE_OPTIONS, i.affectedRoles)],
    [Q.othersNames, tagged(i.othersNames, i.othersMentions)],
    [Q.othersRoles, list(OTHERS_ROLE_OPTIONS, i.othersRoles)],
    [Q.witnesses, tagged(i.witnesses, i.witnessMentions)],
    [Q.description, i.description],
    [Q.leadUp, i.leadUp],
    [Q.askedToStop, one(STOP_OPTIONS, i.askedToStop)],
    [Q.actionTaken, i.actionTaken],
    [Q.evidence, i.evidence],
    [Q.resolutionAttempted, one(YES_NO_OPTIONS, i.resolutionAttempted)],
    [Q.resolved, one(YES_NO_OPTIONS, i.resolved)],
    [Q.comments, i.comments],
    // Questions admins added to the form, as they were asked.
    ...(i.added ?? []).map(({ question, answer }): [string, string | string[]] => [question, answer]),
  ];
  return (
    <dl className="mt-4 grid gap-3">
      {rows.map(([label, answer], index) =>
        answer && (!Array.isArray(answer) || answer.length > 0) ? (
          <div key={`${index}-${label}`}>
            <dt className="text-sm font-semibold">{label}</dt>
            {(Array.isArray(answer) ? answer : [answer]).map((line, n) => (
              <dd key={n} className="mt-0.5 max-w-[75ch] break-words whitespace-pre-line">{line}</dd>
            ))}
          </div>
        ) : null,
      )}
    </dl>
  );
}
