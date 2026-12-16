/**
 * Which built-in questions of the members' forms need an answer (docs/feature-admin-console.md →
 * The members' forms). Admins tick **Required field** on a form's optional questions, and on
 * every Incident Report question but "What happened?", which is always needed; questions the app
 * acts on, such as a session's date, stay needed. Their choice is `FormAdditions.required`. Each
 * form's server code checks answers with `missingAnswers`, only to submit or publish, never for a
 * draft. Shared by server and page code.
 */
import type { FormAdditions } from "~/lib/form-builder";
import { formItems, goneItems, isDeletable, type FormId } from "~/lib/form-wording";
import { INCIDENT_NEEDED } from "~/lib/incidents";

/** The built-in questions with a checkbox that need an answer unless admins say otherwise. */
const NEEDED_BY_DEFAULT: Partial<Record<FormId, readonly string[]>> = { incident: INCIDENT_NEEDED };

/** Boxes to tick, not questions to answer. */
const NOT_QUESTIONS = new Set(["private"]);

/** The built-in questions with a Required field checkbox, in the form's order. */
export function requiredToggles(id: FormId): string[] {
  return formItems(id)
    .filter((item) => item.hideable || (isDeletable(id, item.key) && !NOT_QUESTIONS.has(item.key)))
    .map((item) => item.key);
}

/** Whether the question needs an answer before admins change it. */
export function neededByDefault(id: FormId, key: string) {
  return NEEDED_BY_DEFAULT[id]?.includes(key) ?? false;
}

/** Whether the built-in question with this key needs an answer, with what admins chose. */
export function isRequired(id: FormId, additions: Pick<FormAdditions, "required">, key: string) {
  const chosen = additions.required?.[key];
  return typeof chosen === "boolean" ? chosen : neededByDefault(id, key);
}

/** Whether any built-in question of the form needs an answer, as admins set it. */
export function anyRequired(id: FormId, additions: Pick<FormAdditions, "required">) {
  return requiredToggles(id).some((key) => isRequired(id, additions, key));
}

/** The field a question's answer, and its problem, are posted and shown under. */
export function answerField(key: string) {
  return key.replace(/\.label$/, "");
}

export const ANSWER_THIS = "Answer this question.";

/**
 * Problems with the questions admins made required, keyed by field: those members were asked
 * that have no answer. `answered` says for each question's key whether it has one, or leaves it
 * out when the form didn't ask it, such as a question that shows only after another answer.
 */
export function missingAnswers(id: FormId, additions: FormAdditions, answered: Record<string, boolean | undefined>): Record<string, string> {
  const gone = goneItems(id, additions.hidden);
  const errors: Record<string, string> = {};
  for (const key of requiredToggles(id)) {
    if (gone.has(key) || !isRequired(id, additions, key)) continue;
    if (answered[key] === false) errors[answerField(key)] = ANSWER_THIS;
  }
  return errors;
}

/** Host a Session's questions admins can make required, answered or not. */
export function sessionAnswered(input: { imageKey: string; intention: string; experience: string[] }) {
  return { "photo.label": Boolean(input.imageKey), "intention.label": Boolean(input.intention.trim()), "experience.label": input.experience.length > 0 };
}

/** Problems with Host a Session's required questions, keyed by the editor's fields. */
export function missingSessionAnswers(additions: FormAdditions, input: { imageKey: string; intention: string; experience: string[] }) {
  const { photo, ...rest } = missingAnswers("host-session", additions, sessionAnswered(input));
  return photo ? { ...rest, imageKey: "Add a photo." } : rest;
}
