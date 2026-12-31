/**
 * What admins add to the members' forms in the console's Forms pages, beyond rewording
 * (docs/feature-admin-console.md → Forms): their own questions at the end of a built-in section,
 * their own sections after one, shown always or only when an earlier answer is chosen, as in
 * Google Forms, and which optional built-in questions to hide or Incident Report questions to delete. Built-in questions stay where the
 * app needs them, because the app acts on their answers. Shared by server and page code.
 *
 * Answers to added questions post as `added.<question id>` and are stored on the response as
 * `AddedAnswer`s, with the wording as it was, so they read right after the question changes.
 *
 * A form admins make from scratch with Add New Form (app/lib/custom-forms.ts) has no built-in
 * questions: it is `CUSTOM`, with one slot, `main`, holding all its questions and sections.
 */
import { EXPERIENCE_OPTIONS, TENSION_OPTIONS } from "~/lib/feedback";
import { neededByDefault, requiredToggles } from "~/lib/form-required";
import { FORMS, isDeletable, type FormId, type Wording, type WordingSection } from "~/lib/form-wording";
import {
  AFFECTED_OPTIONS,
  CONTACT_OPTIONS,
  OTHERS_ROLE_OPTIONS,
  PLACE_OPTIONS,
  PREFERENCE_OPTIONS,
  ROLE_OPTIONS,
  STOP_OPTIONS,
  TYPE_OPTIONS,
  YES_NO_OPTIONS,
} from "~/lib/incidents";
import { AI_PERMISSIONS, EXPERIENCE, SESSION_TYPES } from "~/lib/session-form";
import { CONTACT_SUBJECTS } from "~/lib/contact";
import { LOOKING_FOR_OPTIONS } from "~/lib/stitchfest";

/** A form made from scratch: only added questions, in the one slot `CUSTOM_SLOT`. */
export const CUSTOM = "custom";
export const CUSTOM_SLOT = "main";
/** A built-in form, or one made from scratch. */
export type BuilderId = FormId | typeof CUSTOM;

export const ADDED_KINDS = [
  { value: "short", label: "Short answer" },
  { value: "long", label: "Paragraph" },
  { value: "one", label: "Multiple choice" },
  { value: "many", label: "Checkboxes" },
  { value: "dropdown", label: "Dropdown" },
  { value: "text", label: "Text only, no answer" },
  { value: "admins", label: "Tag admins" },
] as const;
export type AddedKind = (typeof ADDED_KINDS)[number]["value"];

/**
 * The kinds of question admins can add to a form. Only the Incident Report asks members to tag
 * admins, because tagging one hides the report from them (app/lib/incidents.ts).
 */
export function kindsFor(id: BuilderId) {
  return ADDED_KINDS.filter((kind) => kind.value !== "admins" || id === "incident");
}

/** Someone members can tag in a Tag admins question. */
export type Taggable = { id: string; name: string };

/** Whether the form has a Tag admins question. */
export function asksForAdmins(id: BuilderId, additions: FormAdditions) {
  return Object.values(additions.slots).some((slot) =>
    [...slot.questions, ...slot.sections.flatMap((section) => section.questions)].some((q) => q.kind === "admins"),
  ) && id === "incident";
}

export function hasChoices(kind: AddedKind) {
  return kind === "one" || kind === "many" || kind === "dropdown";
}

export type Choice = { key: string; label: string };

export type AddedQuestion = {
  id: string;
  kind: AddedKind;
  /** The question, or the text itself for `text`. */
  label: string;
  help: string;
  required: boolean;
  options: Choice[];
};

/** Shows a section only when the answer to `field` includes one of `values`. */
export type Condition = { field: string; values: string[] };

export type AddedSection = {
  id: string;
  heading: string;
  intro: string;
  showIf: Condition | null;
  questions: AddedQuestion[];
};

/** What admins added in one built-in section: questions at its end, and sections after it. */
export type SlotAdditions = { questions: AddedQuestion[]; sections: AddedSection[] };

export type FormAdditions = {
  /**
   * Keys of the built-in questions members don't see: optional ones admins hid
   * (app/lib/form-wording.ts → `optional`), and ones they deleted (→ `deletable`).
   */
  hidden: string[];
  slots: Record<string, SlotAdditions>;
  /**
   * Built-in sections, by slot, whose heading admins deleted (app/lib/form-wording.ts →
   * `memberHeading`). Their questions stay where they are, under the section before.
   */
  deletedSections?: string[];
  /**
   * Built-in questions admins made needed (true) or not (false), where that differs from how the
   * form comes (app/lib/form-required.ts).
   */
  required?: Record<string, boolean>;
};

/** An answer to an added question, as stored on the response. */
export type AddedAnswer = {
  id: string;
  question: string;
  /** What was posted: the text, or the chosen choices' keys. */
  value: string[];
  /** What it reads as: the text, or the chosen choices' labels. */
  answer: string | string[];
  /** For a Tag admins question, whose `value` is the tagged admins' ids and `answer` their names. */
  kind?: "admins";
};

export const NO_ADDITIONS: FormAdditions = { hidden: [], slots: {}, deletedSections: [], required: {} };

export const ADDED_LIMITS = { questions: 100, options: 50, label: 2000, help: 500, option: 300, heading: 200, intro: 2000, short: 500, long: 10000 };

export const addedField = (id: string) => `added.${id}`;

/** A fresh id for a question, section or choice. */
export function newId() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 12);
}

const ID = /^[a-z0-9]{6,32}$/;

// --- Built-in choice questions, which an added section can depend on ---------------------------

/** A built-in question with choices: its field, where it is, its wording key and its choices. */
export type BuiltinChoice = {
  field: string;
  slot: string;
  labelKey: string;
  options: { value: string; labelKey?: string; label: string }[];
  /** For a question the form shows only after another answer. */
  showIf?: Condition;
};

const keyed = (prefix: string, options: readonly { key: string; label: string }[]) =>
  options.map((option) => ({ value: option.key, labelKey: `${prefix}.${option.key}`, label: option.label }));
const valued = (options: readonly { value: string; label: string }[], prefix?: string) =>
  options.map((option) => ({ value: option.value, label: option.label, ...(prefix ? { labelKey: `${prefix}.${option.value}` } : {}) }));
const yesNo = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export const BUILTIN_CHOICES: Record<FormId, BuiltinChoice[]> = {
  "host-session": [
    { field: "sessionTypes", slot: "about", labelKey: "sessionTypes.label", options: valued(SESSION_TYPES) },
    { field: "experience", slot: "about", labelKey: "experience.label", options: valued(EXPERIENCE) },
    {
      field: "recorded",
      slot: "recording",
      labelKey: "recorded.label",
      options: [
        { value: "yes", labelKey: "recorded.yes", label: "Yes" },
        { value: "no", labelKey: "recorded.no", label: "No" },
      ],
    },
    { field: "aiAllowed", slot: "ai", labelKey: "ai.label", options: yesNo },
    { field: "aiPermissions", slot: "ai", labelKey: "aiPermissions.label", options: valued(AI_PERMISSIONS, "aiPermissions"), showIf: { field: "aiAllowed", values: ["yes"] } },
  ],
  "host-feedback": [
    { field: "experience", slot: "feedback", labelKey: "experience", options: keyed("experience", EXPERIENCE_OPTIONS) },
    { field: "hadTensions", slot: "feedback", labelKey: "hadTensions", options: yesNo },
    { field: "tensions", slot: "tension", labelKey: "tensions", options: keyed("tensions", TENSION_OPTIONS) },
    {
      field: "wantsSupport",
      slot: "tension",
      labelKey: "wantsSupport",
      options: [
        { value: "yes", labelKey: "supportYes", label: "Yes" },
        { value: "no", labelKey: "supportNo", label: "No" },
      ],
    },
  ],
  harvest: [],
  "session-content": [
    {
      field: "recordingKinds",
      slot: "recording",
      labelKey: "recording",
      options: [
        { value: "link", labelKey: "link", label: "Link" },
        { value: "file", labelKey: "file", label: "File" },
      ],
    },
  ],
  incident: [
    { field: "contactBy", slot: "followUp", labelKey: "contactBy", options: keyed("contactBy", CONTACT_OPTIONS) },
    { field: "place", slot: "whenWhere", labelKey: "place", options: [...keyed("place", PLACE_OPTIONS), { value: "other", label: "Other" }] },
    { field: "types", slot: "kind", labelKey: "types", options: keyed("types", TYPE_OPTIONS) },
    { field: "affected", slot: "people", labelKey: "affected", options: keyed("affected", AFFECTED_OPTIONS) },
    { field: "affectedRoles", slot: "people", labelKey: "affectedRoles", options: keyed("role", ROLE_OPTIONS) },
    { field: "othersRoles", slot: "people", labelKey: "othersRoles", options: keyed("role", OTHERS_ROLE_OPTIONS) },
    { field: "askedToStop", slot: "happened", labelKey: "askedToStop", options: keyed("askedToStop", STOP_OPTIONS) },
    { field: "resolutionAttempted", slot: "next", labelKey: "resolutionAttempted", options: keyed("yesNo", YES_NO_OPTIONS) },
    { field: "resolved", slot: "next", labelKey: "resolved", options: keyed("yesNo", YES_NO_OPTIONS) },
    { field: "preferences", slot: "next", labelKey: "preferences", options: keyed("preferences", PREFERENCE_OPTIONS) },
  ],
  stitchfest: [{ field: "lookingFor", slot: "stitch", labelKey: "lookingFor", options: keyed("lookingFor", LOOKING_FOR_OPTIONS) }],
  contact: [{ field: "subject", slot: "letter", labelKey: "subject", options: valued(CONTACT_SUBJECTS) }],
  "co-creation": [],
};

/** The form's built-in sections that take additions, in order. */
export function formSlots(id: BuilderId): { slot: string; heading: string; showIf?: Condition }[] {
  if (id === CUSTOM) return [{ slot: CUSTOM_SLOT, heading: "Questions" }];
  return FORMS[id].sections.flatMap((section) => (section.slot ? [{ slot: section.slot, heading: section.heading, showIf: section.showIf }] : []));
}

/** The built-in questions with choices in this slot; a form made from scratch has none. */
function builtinChoices(id: BuilderId, slot: string) {
  return id === CUSTOM ? [] : BUILTIN_CHOICES[id].filter((c) => c.slot === slot);
}

/** The built-in question whose text has this key goes when admins hide or delete it. */
const builtinHideKeys: Record<FormId, Record<string, string>> = {
  "host-session": { experience: "experience.label" },
  "host-feedback": {},
  harvest: {},
  "session-content": { recordingKinds: "recording" },
  stitchfest: {},
  contact: {},
  "co-creation": {},
  // Each of its questions with choices may be deleted, and is keyed by its own field.
  incident: Object.fromEntries(BUILTIN_CHOICES.incident.map((choice) => [choice.field, choice.field])),
};
const builtinHideKey = (id: BuilderId, field: string) => (id === CUSTOM ? undefined : builtinHideKeys[id][field]);

// --- Which questions a section can depend on ----------------------------------------------------

/** A question with choices that an added section may depend on. */
export type ConditionSource = { field: string; label: string; options: { value: string; label: string }[] };

/**
 * The questions with choices that come before the added section at `sectionIndex` after `slot`:
 * built-in ones up to that slot, added ones in that slot or earlier, and those in earlier added
 * sections. Hidden built-in questions can't be depended on.
 */
export function conditionSources(id: BuilderId, additions: FormAdditions, wording: Wording, slot: string, sectionIndex: number): ConditionSource[] {
  const sources: ConditionSource[] = [];
  const hidden = new Set(additions.hidden);
  for (const { slot: name } of formSlots(id)) {
    for (const choice of builtinChoices(id, name)) {
      const hideKey = builtinHideKey(id, choice.field);
      if (hideKey && hidden.has(hideKey)) continue;
      sources.push({
        field: choice.field,
        label: wording[choice.labelKey] ?? choice.field,
        options: choice.options.map((option) => ({ value: option.value, label: (option.labelKey && wording[option.labelKey]) || option.label })),
      });
    }
    const added = additions.slots[name] ?? { questions: [], sections: [] };
    const questions = [...added.questions, ...(name === slot ? added.sections.slice(0, sectionIndex) : added.sections).flatMap((s) => s.questions)];
    for (const question of questions.filter((q) => hasChoices(q.kind))) {
      sources.push({
        field: addedField(question.id),
        label: question.label || "Untitled question",
        options: question.options.map((option) => ({ value: option.key, label: option.label || "Untitled choice" })),
      });
    }
    if (name === slot) break;
  }
  return sources;
}

// --- Checking what the editor saves -------------------------------------------------------------

export type AdditionErrors = Record<string, string>;

/**
 * Reads and checks the editor's additions, posted as JSON. Errors are keyed by the question,
 * choice or section id and the part, such as `<id>.label`, or by `form` for the whole.
 */
export function checkAdditions(
  id: BuilderId,
  raw: unknown,
  wording: Wording,
): { ok: true; additions: FormAdditions } | { ok: false; input: FormAdditions; errors: AdditionErrors } {
  const input = readAdditions(id, raw);
  const errors: AdditionErrors = {};
  const ids = new Set<string>();
  let count = 0;
  const length = (text: string) => [...text].length;

  const checkQuestion = (question: AddedQuestion) => {
    count++;
    if (ids.has(question.id)) errors[`${question.id}.label`] = "Remove this question and add it again.";
    ids.add(question.id);
    if (!question.label) errors[`${question.id}.label`] = question.kind === "text" ? "Write the text." : "Write the question.";
    else if (length(question.label) > ADDED_LIMITS.label) errors[`${question.id}.label`] = `Keep this to ${ADDED_LIMITS.label} characters.`;
    if (length(question.help) > ADDED_LIMITS.help) errors[`${question.id}.help`] = `Keep the hint to ${ADDED_LIMITS.help} characters.`;
    if (!hasChoices(question.kind)) return;
    if (question.options.length === 0) errors[`${question.id}.options`] = "Add at least one choice.";
    else if (question.options.length > ADDED_LIMITS.options) errors[`${question.id}.options`] = `Keep it to ${ADDED_LIMITS.options} choices.`;
    const labels = new Set<string>();
    for (const option of question.options) {
      if (!option.label) errors[`${option.key}.label`] = "Write the choice, or remove it.";
      else if (length(option.label) > ADDED_LIMITS.option) errors[`${option.key}.label`] = `Keep this to ${ADDED_LIMITS.option} characters.`;
      else if (labels.has(option.label.toLowerCase())) errors[`${option.key}.label`] = "This choice is already in the list.";
      labels.add(option.label.toLowerCase());
    }
  };

  for (const { slot } of formSlots(id)) {
    const added = input.slots[slot];
    if (!added) continue;
    added.questions.forEach(checkQuestion);
    added.sections.forEach((section, index) => {
      if (ids.has(section.id)) errors[`${section.id}.heading`] = "Remove this section and add it again.";
      ids.add(section.id);
      if (!section.heading) errors[`${section.id}.heading`] = "Give the section a heading.";
      else if (length(section.heading) > ADDED_LIMITS.heading) errors[`${section.id}.heading`] = `Keep the heading to ${ADDED_LIMITS.heading} characters.`;
      if (length(section.intro) > ADDED_LIMITS.intro) errors[`${section.id}.intro`] = `Keep this to ${ADDED_LIMITS.intro} characters.`;
      if (section.showIf) {
        const source = conditionSources(id, input, wording, slot, index).find((s) => s.field === section.showIf!.field);
        if (!source) errors[`${section.id}.showIf`] = "The question this section depends on is gone or comes later. Choose another.";
        else if (section.showIf.values.length === 0) errors[`${section.id}.showIf`] = "Choose at least one answer that shows this section.";
        else if (section.showIf.values.some((value) => !source.options.some((option) => option.value === value))) {
          errors[`${section.id}.showIf`] = "Choose the answers again: one of them is gone.";
        }
      }
      section.questions.forEach(checkQuestion);
    });
  }
  if (count > ADDED_LIMITS.questions) errors.form = `Keep the added questions to ${ADDED_LIMITS.questions}.`;
  return Object.keys(errors).length > 0 ? { ok: false, input, errors } : { ok: true, additions: input };
}

/**
 * Reads additions from JSON, dropping whatever isn't their shape, slots the form doesn't have and
 * hidden keys that aren't optional questions. Text is trimmed. Used for both the editor's post
 * and what's stored.
 */
export function readAdditions(id: BuilderId, raw: unknown): FormAdditions {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
  }
  const object = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
  const idOf = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : null);

  const readQuestion = (v: unknown): AddedQuestion[] => {
    const q = object(v);
    const questionId = idOf(q.id);
    const kind = kindsFor(id).find((k) => k.value === q.kind)?.value;
    if (!questionId || !kind) return [];
    return [
      {
        id: questionId,
        kind,
        label: text(q.label),
        help: kind === "text" ? "" : text(q.help),
        required: kind !== "text" && q.required === true,
        options: hasChoices(kind)
          ? list(q.options).flatMap((o) => {
              const option = object(o);
              const key = idOf(option.key);
              return key ? [{ key, label: text(option.label) }] : [];
            })
          : [],
      },
    ];
  };

  const form = object(value);
  const slots: Record<string, SlotAdditions> = {};
  const given = object(form.slots);
  for (const { slot } of formSlots(id)) {
    const s = object(given[slot]);
    const questions = list(s.questions).flatMap(readQuestion);
    const sections = list(s.sections).flatMap((v): AddedSection[] => {
      const section = object(v);
      const sectionId = idOf(section.id);
      if (!sectionId) return [];
      const condition = object(section.showIf);
      const field = typeof condition.field === "string" ? condition.field : "";
      return [
        {
          id: sectionId,
          heading: text(section.heading),
          intro: text(section.intro),
          showIf: field ? { field, values: [...new Set(list(condition.values).filter((x): x is string => typeof x === "string"))] } : null,
          questions: list(section.questions).flatMap(readQuestion),
        },
      ];
    });
    if (questions.length || sections.length) slots[slot] = { questions, sections };
  }
  const removable = new Set(
    id === CUSTOM
      ? []
      : [...FORMS[id].sections.flatMap((section) => section.items.filter((item) => item.hideable).map((item) => item.key)), ...Object.keys(FORMS[id].deletable ?? {})],
  );
  const hidden = [...new Set(list(form.hidden).filter((key): key is string => typeof key === "string" && removable.has(key)))];
  const headed = new Set(id === CUSTOM ? [] : FORMS[id].sections.flatMap((section) => (section.memberHeading && section.slot ? [section.slot] : [])));
  const deletedSections = [...new Set(list(form.deletedSections).filter((slot): slot is string => typeof slot === "string" && headed.has(slot)))];
  const required: Record<string, boolean> = {};
  if (id !== CUSTOM) {
    const chosen = object(form.required);
    for (const key of requiredToggles(id)) {
      const needed = chosen[key];
      if (typeof needed === "boolean" && needed !== neededByDefault(id, key)) required[key] = needed;
    }
  }
  return { hidden, slots, deletedSections, required };
}

/** Whether any added question needs an answer. */
export function hasRequired(additions: FormAdditions) {
  return Object.values(additions.slots).some(
    (slot) => slot.questions.some((q) => q.required) || slot.sections.some((section) => section.questions.some((q) => q.required)),
  );
}

/** How many questions admins added, and hid or deleted, for the Forms page. */
export function countAdditions(id: BuilderId, additions: FormAdditions) {
  const added = Object.values(additions.slots).reduce(
    (sum, slot) => sum + slot.questions.length + slot.sections.reduce((n, section) => n + section.questions.length, 0),
    0,
  );
  const sections = Object.values(additions.slots).reduce((sum, slot) => sum + slot.sections.length, 0);
  const deleted = id === CUSTOM ? 0 : additions.hidden.filter((key) => isDeletable(id, key)).length;
  return {
    added,
    sections,
    hidden: additions.hidden.length - deleted,
    deleted,
    sectionsDeleted: additions.deletedSections?.length ?? 0,
    requiredChanged: Object.keys(additions.required ?? {}).length,
  };
}

/** Built-in sections the editor shows in one card, and the card's heading, if it has one. */
export type EditorGroup = { heading: string | null; sections: WordingSection[] };

/**
 * The built-in sections in the editor's cards. A section with no heading, because it has none
 * (`untitled`) or admins deleted it, runs on in the card before, unless that card is the top of
 * the page or admins added sections after it; then it starts a card of its own with no heading.
 */
export function editorGroups(id: FormId, additions: FormAdditions): EditorGroup[] {
  const deleted = new Set(additions.deletedSections ?? []);
  const groups: EditorGroup[] = [];
  for (const section of FORMS[id].sections) {
    const headless = Boolean(section.slot && (section.untitled || deleted.has(section.slot)));
    const last = groups.at(-1);
    const before = last?.sections.at(-1);
    const joins =
      headless && last && last.sections[0]!.slot && before?.slot && (additions.slots[before.slot]?.sections.length ?? 0) === 0;
    if (joins) last.sections.push(section);
    else groups.push({ heading: headless ? null : section.heading, sections: [section] });
  }
  return groups;
}

/** Whether members see the heading of the built-in section at `slot`: one it has, that admins didn't delete. */
export function headingShown(id: BuilderId, additions: FormAdditions, slot: string) {
  if (id === CUSTOM) return false;
  const section = FORMS[id].sections.find((s) => s.slot === slot);
  return Boolean(section?.memberHeading) && !(additions.deletedSections ?? []).includes(slot);
}

// --- Reading a member's answers -----------------------------------------------------------------

/** Posted values by field name, as FormData gives them. */
export type Values = { getAll(name: string): unknown[] };

/** Stored answers, or any values by field name, as `Values`. */
export function valuesOf(record: Record<string, string | string[] | null | undefined | boolean>, answers: AddedAnswer[] = []): Values {
  const byField = new Map<string, string[]>();
  for (const [name, value] of Object.entries(record)) {
    if (value === null || value === undefined || value === false || value === "") continue;
    byField.set(name, Array.isArray(value) ? value : [value === true ? "yes" : value]);
  }
  for (const answer of answers) byField.set(addedField(answer.id), answer.value);
  return { getAll: (name) => byField.get(name) ?? [] };
}

/**
 * Whether each of the form's parts shows, given the answers so far: the built-in sections (by
 * slot) and added sections (by id). A part depending on a question that doesn't show doesn't
 * show either. The members' page works this out as people answer, and the server again from what
 * was posted.
 */
export function visibility(id: BuilderId, additions: FormAdditions, values: Values): Set<string> {
  const shown = new Set<string>();
  const answered = new Map<string, string[]>();
  const strings = (name: string) => values.getAll(name).filter((v): v is string => typeof v === "string" && v !== "");
  const met = (condition: Condition | null | undefined) =>
    !condition || (answered.get(condition.field) ?? []).some((value) => condition.values.includes(value));
  const hidden = new Set(additions.hidden);

  const answer = (questions: AddedQuestion[]) => {
    for (const question of questions) answered.set(addedField(question.id), strings(addedField(question.id)));
  };

  for (const { slot, showIf } of formSlots(id)) {
    const added = additions.slots[slot];
    if (met(showIf)) {
      shown.add(slot);
      for (const choice of builtinChoices(id, slot)) {
        const hideKey = builtinHideKey(id, choice.field);
        if ((hideKey && hidden.has(hideKey)) || !met(choice.showIf)) continue;
        answered.set(choice.field, strings(choice.field));
      }
      answer(added?.questions ?? []);
    }
    // Sections added after a built-in section stand on their own, even when it doesn't show.
    for (const section of added?.sections ?? []) {
      if (!met(section.showIf)) continue;
      shown.add(section.id);
      answer(section.questions);
    }
  }
  return shown;
}

/** The added questions a member was shown, in order. */
function shownQuestions(id: BuilderId, additions: FormAdditions, values: Values): AddedQuestion[] {
  const shown = visibility(id, additions, values);
  return formSlots(id).flatMap(({ slot }) => {
    const added = additions.slots[slot];
    if (!added) return [];
    return [
      ...(shown.has(slot) ? added.questions : []),
      ...added.sections.filter((section) => shown.has(section.id)).flatMap((section) => section.questions),
    ];
  });
}

/**
 * Reads the answers to the added questions the member was shown, ignoring the rest. Unless it's
 * a `draft`, a required question needs an answer. Errors are keyed by the question's field.
 */
export function readAddedAnswers(
  id: BuilderId,
  additions: FormAdditions,
  values: Values,
  options: { draft?: boolean; admins?: readonly Taggable[] } = {},
): { answers: AddedAnswer[]; errors: Record<string, string> } {
  const answers: AddedAnswer[] = [];
  const errors: Record<string, string> = {};
  for (const question of shownQuestions(id, additions, values)) {
    if (question.kind === "text") continue;
    const field = addedField(question.id);
    const posted = values.getAll(field).filter((v): v is string => typeof v === "string");
    if (question.kind === "admins") {
      // Only people who are admins now count. Tagging one hides the report from them, so someone
      // posted who isn't listed any more is refused rather than left out unsaid.
      const ids = new Set(posted.filter(Boolean));
      const tagged = (options.admins ?? []).filter((admin) => ids.has(admin.id));
      if (tagged.length < ids.size && !options.draft) {
        errors[field] = "Someone you tagged is no longer listed as an admin, so we took their name off and haven't sent the report. Check who is tagged, then send it again.";
        continue;
      }
      if (tagged.length === 0) {
        if (question.required && !options.draft) errors[field] = "Choose at least one admin.";
        continue;
      }
      answers.push({ id: question.id, question: question.label, value: tagged.map((a) => a.id), answer: tagged.map((a) => a.name), kind: "admins" });
      continue;
    }
    if (hasChoices(question.kind)) {
      const keys = new Set(posted);
      const chosen = question.options.filter((option) => keys.has(option.key)).slice(0, question.kind === "many" ? undefined : 1);
      if (chosen.length === 0) {
        if (question.required && !options.draft) errors[field] = question.kind === "many" ? "Choose at least one." : "Choose one.";
        continue;
      }
      const labels = chosen.map((option) => option.label);
      answers.push({ id: question.id, question: question.label, value: chosen.map((option) => option.key), answer: question.kind === "many" ? labels : labels[0]! });
      continue;
    }
    const answer = (posted[0] ?? "").replace(/\r\n/g, "\n").trim();
    const max = question.kind === "short" ? ADDED_LIMITS.short : ADDED_LIMITS.long;
    if (!answer) {
      if (question.required && !options.draft) errors[field] = "Answer this question.";
    } else if ([...answer].length > max) {
      errors[field] = `Keep this to ${max.toLocaleString("en-US")} characters.`;
    } else {
      answers.push({ id: question.id, question: question.label, value: [answer], answer });
    }
  }
  return { answers, errors };
}

/** Stored answers, read back defensively: jsonb written by this module, but checked anyway. */
export function storedAnswers(raw: unknown): AddedAnswer[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): AddedAnswer[] => {
    if (!entry || typeof entry !== "object") return [];
    const { id, question, value, answer, kind } = entry as Record<string, unknown>;
    if (typeof id !== "string" || typeof question !== "string" || !Array.isArray(value)) return [];
    const strings = value.filter((v): v is string => typeof v === "string");
    const read = Array.isArray(answer) ? answer.filter((v): v is string => typeof v === "string") : typeof answer === "string" ? answer : strings.join(", ");
    return [{ id, question, value: strings, answer: read, ...(kind === "admins" ? { kind } : {}) }];
  });
}
