/**
 * A sent incident report as questions and answers, what the reporter wants first. The console's
 * Incident reports page and the email to team@limicon.org both show reports this way.
 */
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
  type IncidentAnswers,
  type Option,
} from "~/lib/incidents";
import { zoneName } from "~/lib/format-time";
import type { Mention } from "~/lib/mentions";

/** One question and its answer. A names answer keeps its tags, so a page can link them. */
export type IncidentRow = { question: string; answer: string | string[]; mentions?: Mention[] };

const format = (at: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", options).format(at);

/**
 * When it happened, as the reporter gave it: a day, and perhaps a time in their own zone. Null
 * when the form asked for neither.
 */
export function occurred(i: Pick<IncidentAnswers, "occurredOn" | "occurredTime" | "occurredZone">): string | null {
  if (!i.occurredOn && !i.occurredTime) return null;
  // Read and shown as UTC, so the day and time stay exactly as they were entered.
  const at = new Date(`${i.occurredOn ?? "2000-01-01"}T${i.occurredTime ?? "00:00"}:00Z`);
  const time = i.occurredTime && `${format(at, { timeStyle: "short", timeZone: "UTC" })} (${zoneName(i.occurredZone)})`;
  if (!i.occurredOn) return time;
  const day = format(at, { dateStyle: "medium", timeZone: "UTC" });
  return time ? `${day}, ${time}` : day;
}

/**
 * Every answered question, what the reporter wants first. Unanswered ones are left out, as are
 * questions the form didn't ask because admins deleted them; answers sent before stay.
 */
export function incidentRows(i: IncidentAnswers & { reporterEmail: string | null }): IncidentRow[] {
  const list = (options: readonly Option[], keys: string[], other: string | null = null) =>
    [...keys.map((key) => optionLabel(options, key)), ...(other ? [`Other: ${other}`] : [])];
  const one = (options: readonly Option[], key: string | null) => key && optionLabel(options, key);
  const contact =
    i.contactBy === "phone" ? `Phone: ${i.phone}` : i.contactBy === "email" && i.reporterEmail ? `Email: ${i.reporterEmail}` : one(CONTACT_OPTIONS, i.contactBy);
  const rows: [string, string | string[] | null, Mention[]?][] = [
    [Q.preferences, list(PREFERENCE_OPTIONS, i.preferences)],
    [Q.contactBy, contact && i.contactBy !== "email" && i.reporterEmail ? [contact, `Account email: ${i.reporterEmail}`] : contact],
    [Q.types, list(TYPE_OPTIONS, i.types, i.typesOther)],
    ["When did it happen?", occurred(i)],
    [Q.place, i.place === "other" ? `Other: ${i.placeOther}` : one(PLACE_OPTIONS, i.place)],
    [Q.placeDetails, i.placeDetails],
    [Q.affected, one(AFFECTED_OPTIONS, i.affected)],
    [Q.affectedNames, i.affectedNames, i.affectedMentions],
    [Q.affectedRoles, list(ROLE_OPTIONS, i.affectedRoles)],
    [Q.othersNames, i.othersNames, i.othersMentions],
    [Q.othersRoles, list(OTHERS_ROLE_OPTIONS, i.othersRoles)],
    [Q.witnesses, i.witnesses, i.witnessMentions],
    [Q.description, i.description],
    [Q.leadUp, i.leadUp],
    [Q.askedToStop, one(STOP_OPTIONS, i.askedToStop)],
    [Q.actionTaken, i.actionTaken],
    [Q.evidence, i.evidence],
    [Q.resolutionAttempted, one(YES_NO_OPTIONS, i.resolutionAttempted)],
    [Q.resolved, one(YES_NO_OPTIONS, i.resolved)],
    [Q.comments, i.comments],
    // Questions admins added to the form, as they were asked.
    ...(i.added ?? []).map(({ question, answer }): [string, string | string[] | null] => [question, answer]),
  ];
  return rows.flatMap(([question, answer, mentions]) =>
    answer && (!Array.isArray(answer) || answer.length > 0) ? [{ question, answer, ...(mentions ? { mentions } : {}) }] : [],
  );
}
