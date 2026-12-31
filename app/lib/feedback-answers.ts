/**
 * A submitted Session Host Feedback or Session Participant Feedback as questions and answers, worded as admins
 * word the form now. The member's own view of a form they sent and Admin → Forms → Submissions
 * both show answers this way.
 */

import { EXPERIENCE_OPTIONS, TENSION_OPTIONS, type Harvest, type HostFeedback } from "~/lib/feedback";
import type { AddedAnswer } from "~/lib/form-builder";
import { relabel, type Wording } from "~/lib/form-wording";

/** One question and its answer: text, or the options they chose. */
export type Answer = { question: string; answer: string | string[] | null };

/** The labels of the options chosen, and what was written beside Other. */
export function chosen(options: readonly { key: string; label: string }[], keys: string[], other: string | null) {
  const labels = options.filter((option) => keys.includes(option.key)).map((option) => option.label);
  return other ? [...labels, `Other: ${other}`] : labels;
}

export function hostAnswers(form: HostFeedback, w: Wording): Answer[] {
  const answers: Answer[] = [
    { question: w.participantCount!, answer: form.participantCount === null ? null : String(form.participantCount) },
    { question: w.experience!, answer: chosen(relabel(EXPERIENCE_OPTIONS, w, "experience"), form.experience, form.experienceOther) },
    { question: w.howItWent!, answer: form.howItWent },
    { question: w.organizerFeedback!, answer: form.organizerFeedback },
    { question: w.hadTensions!, answer: form.hadTensions ? "Yes" : "No" },
  ];
  if (!form.hadTensions) return answers;
  return [
    ...answers,
    { question: w.tensions!, answer: chosen(relabel(TENSION_OPTIONS, w, "tensions"), form.tensions, form.tensionsOther) },
    { question: w.tensionsDescription!, answer: form.tensionsDescription },
    { question: w.wantsSupport!, answer: form.wantsSupport ? w.supportYes! : w.supportNo! },
  ];
}

export function harvestAnswers(form: Harvest, w: Wording): Answer[] {
  return [
    { question: w.takeaway!, answer: form.takeaway },
    { question: w.feedBack!, answer: form.feedBack },
    { question: w.attractedRepelled!, answer: form.attractedRepelled },
    { question: w.oneWord!, answer: form.oneWord },
  ];
}

/**
 * Every answer on a sent form, in order: the form's own questions, leaving out any admins hid
 * since unless it was answered, then added questions as they were asked.
 */
export function formAnswers(
  sent: { host?: HostFeedback | null; harvest?: Harvest | null; added?: AddedAnswer[] },
  wording: Wording,
  hidden: string[],
): Answer[] {
  const own = (sent.host ? hostAnswers(sent.host, wording) : sent.harvest ? harvestAnswers(sent.harvest, wording) : []).filter(
    ({ question, answer }) => answer !== null || !hidden.includes(question),
  );
  return [...own, ...(sent.added ?? []).map(({ question, answer }) => ({ question, answer }))];
}
