/**
 * The Incident Report form (docs/feature-incident-reports.md): its questions, choices and checks.
 * The app already knows who is reporting, so it doesn't ask for their name or email. The first
 * types of incident are the Code of Conduct's own examples; keep them in step with it. Shared by
 * server and page code.
 */
import type { AddedAnswer } from "~/lib/form-builder";
import type { Mention } from "~/lib/mentions";
import { instantToZoned } from "~/lib/zoned-time";

export type Option = { key: string; label: string };

export const CONTACT_OPTIONS = [
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "none", label: "Please don't contact me unless you need to" },
] as const satisfies readonly Option[];

export const PLACE_OPTIONS: readonly Option[] = [
  { key: "session", label: "During a session" },
  { key: "around_session", label: "Just before or after a session" },
  { key: "in_person", label: "At an in-person gathering" },
  { key: "community", label: "In Community Discussions or Announcements" },
  { key: "chat", label: "In a private chat or message" },
];

export const TYPE_OPTIONS: readonly Option[] = [
  {
    key: "disparaging_comments",
    label:
      "Disparaging comments about someone's gender identity or expression, sexual orientation, disability, appearance, body size, race, ethnicity, age, religion, nationality or similar",
  },
  { key: "intimidation", label: "Deliberate intimidation" },
  { key: "stalking", label: "Stalking" },
  { key: "disruption", label: "Sustained disruption of a session or event" },
  { key: "recording", label: "Harassing photography or recording" },
  { key: "physical_contact", label: "Inappropriate physical contact" },
  { key: "sexual_attention", label: "Unwelcome sexual attention" },
  { key: "did_not_stop", label: "Not stopping when asked to stop" },
  { key: "confidentiality", label: "Sharing someone's personal information from a session" },
  { key: "conflict", label: "Conflict or tension between people" },
  { key: "injury", label: "Accident, injury or medical emergency" },
  { key: "property", label: "Damage to property" },
];

export const AFFECTED_OPTIONS: readonly Option[] = [
  { key: "me", label: "Me" },
  { key: "someone_else", label: "Someone else, or several other people" },
  { key: "me_and_others", label: "Me and other people" },
];

/**
 * What someone was doing at the time, not what kind of member they are: any member can host, so
 * someone is a host only in a session or gathering they were hosting.
 */
export const ROLE_OPTIONS: readonly Option[] = [
  { key: "host", label: "Host or co-host of that session or gathering" },
  { key: "participant", label: "Participant in that session or gathering" },
  { key: "member", label: "Member, not in a session or gathering at the time" },
  { key: "organizer", label: "Acting for the Organizing Team" },
  { key: "outside", label: "Not a Limicon member" },
  { key: "unsure", label: "I'm not sure" },
];

export const OTHERS_ROLE_OPTIONS: readonly Option[] = [...ROLE_OPTIONS, { key: "nobody", label: "Nobody else was involved" }];

/** The roles someone could have had in that place: nobody hosts or takes part in a session in Community or a chat. */
export function rolesAt(options: readonly Option[], place: string | null): readonly Option[] {
  const online = place === "community" || place === "chat";
  return online ? options.filter((option) => option.key !== "host" && option.key !== "participant") : options;
}

export const STOP_OPTIONS: readonly Option[] = [
  { key: "stopped", label: "Yes, and they stopped" },
  { key: "continued", label: "Yes, and they didn't stop" },
  { key: "not_asked", label: "No" },
  { key: "unsure", label: "I'm not sure, or this doesn't apply" },
];

export const YES_NO_OPTIONS: readonly Option[] = [
  { key: "yes", label: "Yes" },
  { key: "no", label: "No" },
  { key: "unsure", label: "I'm not sure" },
];

export const PREFERENCE_OPTIONS: readonly Option[] = [
  { key: "talk_first", label: "I'd like to talk with the Organizing Team before anything else happens." },
  { key: "mediation", label: "I'm open to a mediated conversation with the people involved." },
  { key: "unnamed", label: "I'd like Limicon to take action without telling the people involved that I reported it." },
  {
    key: "record_only",
    label: "I'm only letting you know, and would prefer no further action. I understand Limicon may still need to act to keep people safe.",
  },
  { key: "unsure", label: "I'm not sure yet." },
];

/** Each question's wording, on the form and in the console. */
export const INCIDENT_QUESTIONS = {
  contactBy: "How should we follow up with you?",
  phone: "Your phone number",
  occurredOn: "Date of the incident",
  occurredTime: "Time of the incident",
  place: "Where did it happen?",
  placeDetails: "Which session, post, gathering or place?",
  types: "What kind of incident was it?",
  affected: "Who was harmed or affected?",
  affectedNames: "Names of the people harmed or affected, besides you",
  affectedRoles: "At the time, what was the role of each person harmed or affected?",
  othersNames: "Names of anyone else involved",
  othersRoles: "At the time, what was the role of each other person involved?",
  witnesses: "Who was hosting, and who else saw or heard what happened?",
  description: "What happened?",
  leadUp: "What led up to it?",
  askedToStop: "Was anyone asked to stop?",
  actionTaken: "What was done at the time, if anything?",
  evidence: "Is there a recording, chat log, screenshot or anything else that shows what happened?",
  resolutionAttempted: "Has anyone tried to resolve it?",
  resolved: "Has it been resolved?",
  preferences: "What would you like to happen next?",
  comments: "Anything else you'd like us to know, ask or do?",
  private: "Hide this report from the people I've tagged",
} as const;

/**
 * A report's answers. A question admins deleted from the form (app/lib/form-wording.ts →
 * `deletable`) is null or empty on the reports sent after.
 */
export type IncidentAnswers = {
  contactBy: "email" | "phone" | "none" | null;
  phone: string | null;
  /** "2027-03-21", and "15:30" or null, in `occurredZone`. */
  occurredOn: string | null;
  occurredTime: string | null;
  occurredZone: string;
  place: string | null;
  placeOther: string | null;
  placeDetails: string | null;
  types: string[];
  typesOther: string | null;
  affected: string | null;
  affectedNames: string | null;
  affectedRoles: string[];
  othersNames: string | null;
  othersRoles: string[];
  witnesses: string | null;
  description: string;
  leadUp: string | null;
  askedToStop: string | null;
  actionTaken: string | null;
  evidence: string | null;
  resolutionAttempted: string | null;
  resolved: string | null;
  preferences: string[];
  comments: string | null;
  /** The members each names answer tags with "@Name". */
  affectedMentions: Mention[];
  othersMentions: Mention[];
  witnessMentions: Mention[];
  /** The reporter asked that the report be hidden from everyone they tagged. */
  private: boolean;
  /** Who can't see the report: admins tagged in a Tag admins question, and everyone tagged when it's private. */
  hiddenFrom: string[];
  /** Answers to the questions admins added (app/lib/form-builder.ts). */
  added?: AddedAnswer[];
};

/** The answers where members can be tagged, each with the field its tags are posted as. */
export const TAG_FIELDS = [
  { answer: "affectedNames", tags: "affectedMentions" },
  { answer: "othersNames", tags: "othersMentions" },
  { answer: "witnesses", tags: "witnessMentions" },
] as const;

export type IncidentTags = Pick<IncidentAnswers, "affectedMentions" | "othersMentions" | "witnessMentions">;

/**
 * Whether a report tags someone, under any question. An admin it tags can't address it: the form
 * doesn't say who a report is against, so every tag counts.
 */
export const isTaggedIn = (tags: IncidentTags, profileId: string) =>
  [...tags.affectedMentions, ...tags.othersMentions, ...tags.witnessMentions].some((m) => m.id === profileId);

/**
 * Adds the members the answers tag, and whom the report is hidden from: the `admins` tagged in a
 * Tag admins question always, and everyone tagged when it's private. A private report needs
 * someone tagged, or it would be hidden from nobody while the reporter thinks otherwise. For the
 * same reason it's refused when an answer lost a tag (`lost`).
 */
export function withTags(
  value: IncidentAnswers,
  tags: IncidentTags,
  admins: readonly string[] = [],
  lost: readonly string[] = [],
): { ok: true; value: IncidentAnswers } | { ok: false; errors: Record<string, string> } {
  if (value.private && lost.length) {
    const problem = "We couldn't match everyone you tagged here, so the report wouldn't be hidden from them. Delete their names, then type @ and choose them again.";
    return { ok: false, errors: Object.fromEntries(lost.map((answer) => [answer, problem])) };
  }
  const mentioned = value.private ? [...tags.affectedMentions, ...tags.othersMentions, ...tags.witnessMentions].map((m) => m.id) : [];
  const hiddenFrom = [...new Set([...mentioned, ...admins])];
  if (value.private && hiddenFrom.length === 0) {
    return { ok: false, errors: { private: "Tag the people to hide it from by typing @ and their name above, or untick this box." } };
  }
  return { ok: true, value: { ...value, ...tags, hiddenFrom } };
}

export const SHORT_MAX = 500;
export const LONG_MAX = 10000;

/** A choice's wording, or its key if the choice is no longer offered. */
export function optionLabel(options: readonly Option[], key: string): string {
  return options.find((option) => option.key === key)?.label ?? key;
}

function isRealDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** The admins tagged in the report's Tag admins questions, by id. */
export function taggedAdmins(added: readonly AddedAnswer[]): string[] {
  return [...new Set(added.filter((answer) => answer.kind === "admins").flatMap((answer) => answer.value))];
}

/** The questions a report needs answered, unless admins choose otherwise (app/lib/form-required.ts). */
export const INCIDENT_NEEDED: readonly string[] = [
  "contactBy", "occurredOn", "place", "types", "affected", "affectedRoles", "othersRoles", "resolutionAttempted", "resolved", "preferences",
];

/**
 * Reads and checks the form. `zone` is the reporter's time zone, which the date and time are in.
 * Text that's too long is refused rather than cut, so a report is never saved with part missing.
 * `removed` holds the questions admins hid or deleted: they aren't asked, so nothing is kept for
 * them, even if posted. `needed` says which questions need an answer; "What happened?" always does.
 */
export function parseIncident(
  form: FormData,
  zone: string,
  now = new Date(),
  { removed = [], needed = (key: string) => INCIDENT_NEEDED.includes(key) }: { removed?: Iterable<string>; needed?: (key: string) => boolean } = {},
): { ok: true; value: IncidentAnswers } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const gone = new Set(removed);
  const asked = (name: string) => !gone.has(name);

  const text = (name: string, max: number) => {
    // Browsers count a line break as one character but send two.
    const value = String(form.get(name) ?? "").replace(/\r\n/g, "\n").trim();
    if (value.length > max) errors[name] = `Keep it to ${max.toLocaleString("en-US")} characters.`;
    return value || null;
  };
  /** A question's written answer, or null when it isn't asked. */
  const answer = (name: string, max: number) => {
    if (!asked(name)) return null;
    const value = text(name, max);
    if (!value && needed(name)) errors[name] = "Answer this question.";
    return value;
  };
  /** The one choice made, or null. */
  const one = (name: string, options: readonly Option[]) => {
    if (!asked(name)) return null;
    const value = String(form.get(name) ?? "");
    const chosen = options.some((option) => option.key === value) ? value : null;
    if (chosen === null && needed(name)) errors[name] = "Choose one.";
    return chosen;
  };
  /** The choices made; none when it isn't asked. */
  const many = (name: string, options: readonly Option[], other = false) => {
    if (!asked(name)) return [];
    const values = new Set(form.getAll(name).map(String));
    const chosen = options.filter((option) => values.has(option.key)).map((option) => option.key);
    if (chosen.length === 0 && !other && needed(name)) errors[name] = "Choose at least one.";
    return chosen;
  };

  const contactBy = one("contactBy", CONTACT_OPTIONS) as IncidentAnswers["contactBy"];
  // A number typed and then hidden by another choice isn't kept.
  const phone = contactBy === "phone" ? text("phone", 50) : null;
  if (contactBy === "phone" && !phone) errors.phone = "Enter your phone number, or choose another way to follow up.";

  const occurredOn = (asked("occurredOn") && String(form.get("occurredOn") ?? "")) || null;
  if (occurredOn === null) {
    if (asked("occurredOn") && needed("occurredOn")) errors.occurredOn = "Enter the date. If you're not sure, give your best guess and say so below.";
  } else if (!isRealDate(occurredOn)) errors.occurredOn = "Enter the date. If you're not sure, give your best guess and say so below.";
  else if (occurredOn < "2000-01-01") errors.occurredOn = "Check the year.";
  else if (occurredOn > instantToZoned(now, zone).date) errors.occurredOn = "The date can't be in the future.";
  const occurredTime = (asked("occurredTime") && String(form.get("occurredTime") ?? "")) || null;
  if (occurredTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(occurredTime)) errors.occurredTime = "Enter a time, such as 3:30 PM, or leave it blank.";
  else if (!occurredTime && asked("occurredTime") && needed("occurredTime")) errors.occurredTime = "Enter the time. If you're not sure, give your best guess.";

  const place = one("place", [...PLACE_OPTIONS, { key: "other", label: "Other" }]);
  const placeOther = place === "other" ? text("placeOther", SHORT_MAX) : null;
  if (place === "other" && !placeOther) errors.place = "Say where it happened.";

  // "Other" counts only with something written beside it.
  const typesOther = asked("types") && form.get("typesOtherOn") === "on" ? text("typesOther", SHORT_MAX) : null;
  const types = many("types", TYPE_OPTIONS, true);
  if (asked("types") && needed("types") && types.length === 0 && !typesOther) errors.types = "Choose at least one, or describe it beside Other.";
  // These two sit inside their question, which shows their problem.
  if (errors.placeOther) errors.place = errors.placeOther;
  if (errors.typesOther) errors.types = errors.typesOther;

  const othersRoles = many("othersRoles", rolesAt(OTHERS_ROLE_OPTIONS, place));
  if (othersRoles.length > 1 && othersRoles.includes("nobody")) {
    errors.othersRoles = "Choose “Nobody else was involved” on its own, or untick it.";
  }

  const description = text("description", LONG_MAX);
  if (!description) errors.description = "Describe what happened, in as much or as little detail as you can.";

  const value: IncidentAnswers = {
    contactBy,
    phone,
    occurredOn,
    occurredTime,
    occurredZone: zone,
    place,
    placeOther,
    placeDetails: answer("placeDetails", SHORT_MAX),
    types,
    typesOther,
    affected: one("affected", AFFECTED_OPTIONS),
    affectedNames: answer("affectedNames", SHORT_MAX),
    affectedRoles: many("affectedRoles", rolesAt(ROLE_OPTIONS, place)),
    othersNames: answer("othersNames", SHORT_MAX),
    othersRoles,
    witnesses: answer("witnesses", SHORT_MAX),
    description: description ?? "",
    leadUp: answer("leadUp", LONG_MAX),
    askedToStop: one("askedToStop", STOP_OPTIONS),
    actionTaken: answer("actionTaken", LONG_MAX),
    evidence: answer("evidence", LONG_MAX),
    resolutionAttempted: one("resolutionAttempted", YES_NO_OPTIONS),
    resolved: one("resolved", YES_NO_OPTIONS),
    preferences: many("preferences", PREFERENCE_OPTIONS),
    comments: answer("comments", LONG_MAX),
    // Who the tags are is checked against the database by the caller, then added with `withTags`.
    affectedMentions: [],
    othersMentions: [],
    witnessMentions: [],
    private: asked("private") && form.get("private") === "on",
    hiddenFrom: [],
  };
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, value };
}
