import type { AddedKind } from "~/lib/form-builder";
import type { FormId, WordingItem } from "~/lib/form-wording";

/**
 * How the console's form editor lays out a built-in form: each question in a box of its own with
 * its hints and choices, the way members see it, and every other piece of wording (an
 * introduction, a paragraph) in a box of its own.
 */

/** How members answer: an added question's kind, or one of the built-in questions' own formats. */
export type ResponseFormat = AddedKind | "date" | "time" | "phone" | "number" | "names" | "people" | "checkbox" | "photo" | "files" | "voice";

export const FORMAT_LABELS: Record<ResponseFormat, string> = {
  short: "Short answer",
  long: "Paragraph",
  one: "Multiple choice",
  many: "Checkboxes",
  dropdown: "Dropdown",
  text: "Text only, no answer",
  admins: "Tag admins",
  date: "Date",
  time: "Time",
  phone: "Phone number",
  number: "Number",
  names: "Names, with @ tags",
  people: "Members, chosen by name",
  checkbox: "One checkbox",
  photo: "Photo",
  files: "Files",
  voice: "Voice note",
};

/** Formats members answer by choosing among the question's choices. */
export function choosesFrom(format: ResponseFormat) {
  return format === "one" || format === "many" || format === "dropdown";
}

/** Built-in questions not answered as Short answer, by form and the key of the question's text. */
const FORMATS: Partial<Record<FormId, Record<string, ResponseFormat>>> = {
  incident: {
    contactBy: "one",
    phone: "phone",
    occurredOn: "date",
    occurredTime: "time",
    place: "one",
    types: "many",
    affected: "one",
    affectedNames: "names",
    affectedRoles: "many",
    othersNames: "names",
    othersRoles: "many",
    witnesses: "names",
    private: "checkbox",
    description: "long",
    leadUp: "long",
    askedToStop: "one",
    actionTaken: "long",
    evidence: "long",
    resolutionAttempted: "one",
    resolved: "one",
    preferences: "many",
    comments: "long",
  },
  "host-session": {
    "description.label": "long",
    "photo.label": "photo",
    "intention.label": "long",
    "sessionTypes.label": "many",
    "experience.label": "many",
    "coHosts.label": "people",
    "date.label": "date",
    "start.label": "time",
    "length.label": "number",
    "timeZone.label": "dropdown",
    "repeat.label": "dropdown",
    "yearRound.label": "checkbox",
    "venue.label": "long",
    "recorded.label": "one",
    "audience.label": "one",
    "ai.label": "one",
    "aiPermissions.label": "many",
  },
  "host-feedback": {
    voiceNote: "voice",
    participantCount: "number",
    experience: "many",
    howItWent: "long",
    organizerFeedback: "long",
    hadTensions: "one",
    tensions: "many",
    tensionsDescription: "long",
    wantsSupport: "one",
  },
  harvest: { voiceNote: "voice", takeaway: "long", feedBack: "long", attractedRepelled: "long" },
  "session-content": { files: "files", recording: "one", linkLabel: "short", fileLabel: "files" },
  stitchfest: { photo: "photo", description: "long", lookingFor: "many" },
  contact: { subject: "dropdown", message: "long" },
  "co-creation": { body: "long" },
};

/** Choices two questions share, by the question's key and the prefix of the choices' keys. */
const SHARED_CHOICES: Partial<Record<FormId, Record<string, string>>> = {
  incident: { affectedRoles: "role.", othersRoles: "role.", resolutionAttempted: "yesNo.", resolved: "yesNo." },
};

/** Choices that come after a later question in the wording but belong to this one. */
const OWN_CHOICES: Partial<Record<FormId, Record<string, string[]>>> = {
  "session-content": { recording: ["link", "file"] },
};

export function builtInFormat(id: FormId, key: string): ResponseFormat {
  return FORMATS[id]?.[key] ?? "short";
}

export type QuestionBlock = {
  type: "question";
  question: WordingItem;
  format: ResponseFormat;
  hints: WordingItem[];
  choices: WordingItem[];
  /** Another question shows the same choices, so rewording one rewords both. */
  shared: boolean;
};
export type TextBlock = { type: "text"; item: WordingItem };
export type Block = QuestionBlock | TextBlock;

const startsQuestion = (item: WordingItem) => item.label.startsWith("Question") || item.label === "Checkbox";

/**
 * A section's wording as boxes: a question takes the hints and choices after it, and anything else
 * stands alone. Two questions that share choices both show them.
 */
export function blocksOf(id: FormId, items: readonly WordingItem[]): Block[] {
  const blocks: Block[] = [];
  let current: QuestionBlock | null = null;
  for (const item of items) {
    if (startsQuestion(item)) {
      current = { type: "question", question: item, format: builtInFormat(id, item.key), hints: [], choices: [], shared: false };
      blocks.push(current);
    } else if (current && item.label.startsWith("Hint")) current.hints.push(item);
    else if (current && item.label === "Choice") current.choices.push(item);
    else {
      current = null;
      blocks.push({ type: "text", item });
    }
  }
  const questions = blocks.filter((b): b is QuestionBlock => b.type === "question");
  for (const [key, choiceKeys] of Object.entries(OWN_CHOICES[id] ?? {})) {
    const owner = questions.find((b) => b.question.key === key);
    if (!owner) continue;
    const mine = questions.flatMap((b) => b.choices).filter((c) => choiceKeys.includes(c.key));
    for (const block of questions) block.choices = block.choices.filter((c) => !choiceKeys.includes(c.key));
    owner.choices = mine;
  }
  const shared = SHARED_CHOICES[id] ?? {};
  for (const block of questions) {
    const prefix = shared[block.question.key];
    if (!prefix) continue;
    block.choices = questions.flatMap((other) => other.choices).filter((c, i, all) => c.key.startsWith(prefix) && all.findIndex((x) => x.key === c.key) === i);
    block.shared = true;
  }
  return blocks;
}
