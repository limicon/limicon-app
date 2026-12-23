/** Checking an automated email's edited wording, for each console page that edits one. Pure. */
import type { Automation } from "./automations";
import { SUBJECT_MAX } from "./campaigns";
import { unknownFields } from "./email-fields";
import { readRichText, richTextToPlain, type RichDoc } from "./rich-text";

export type AutomationErrors = { subject?: string; body?: string };

/** The form's subject and wording, or what's wrong: either one empty, or using a field this email doesn't fill in. */
export function checkAutomationForm(
  form: FormData,
  automation: Automation,
): { ok: true; values: { subject: string; body: RichDoc } } | { ok: false; errors: AutomationErrors } {
  const typed = form.get("subject");
  const subject = typeof typed === "string" ? typed.replace(/\s+/g, " ").trim() : "";
  const body = readRichText(form.get("body"));
  const plain = body ? richTextToPlain(body) : "";
  const allowed = automation.fields.map((f) => f.name);
  const errors: AutomationErrors = {};
  if (!subject) errors.subject = "Give the email a subject.";
  else if ([...subject].length > SUBJECT_MAX) errors.subject = `Keep the subject to ${SUBJECT_MAX} characters.`;
  else if (unknownFields(subject, allowed).length) errors.subject = unknownMessage(unknownFields(subject, allowed));
  if (!plain.trim()) errors.body = "Write the email.";
  else if (unknownFields(plain, allowed).length) errors.body = unknownMessage(unknownFields(plain, allowed));
  if (errors.subject || errors.body) return { ok: false, errors };
  return { ok: true, values: { subject, body: body! } };
}

function unknownMessage(fields: string[]): string {
  return `${fields.join(", ")} ${fields.length === 1 ? "isn't a field" : "aren't fields"} this email fills in. Use one from the list, or take the braces off.`;
}
