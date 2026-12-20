import { expect, test } from "vitest";

import { HARVEST_QUESTIONS, HOST_QUESTIONS, type HostFeedback } from "./feedback";
import { chosen, formAnswers } from "./feedback-answers";

const wording: Record<string, string> = { ...HOST_QUESTIONS, ...HARVEST_QUESTIONS };

const host: HostFeedback = {
  participantCount: 5,
  experience: ["fun"],
  experienceOther: "Rainy",
  howItWent: null,
  organizerFeedback: null,
  hadTensions: false,
  tensions: [],
  tensionsOther: null,
  tensionsDescription: null,
  wantsSupport: null,
  voiceNoteKey: null,
};

test("chosen lists the picked options' labels, then Other", () => {
  expect(chosen([{ key: "a", label: "A" }, { key: "b", label: "B" }], ["b"], "C")).toEqual(["B", "Other: C"]);
});

test("a host's answers skip the tension questions when there were none, and hidden unanswered ones", () => {
  const answers = formAnswers(
    { host, added: [{ id: "q1", question: "Snacks?", value: ["Yes"], answer: "Yes" }] },
    wording,
    [HOST_QUESTIONS.howItWent],
  );
  expect(answers.map((a) => a.question)).toEqual([
    HOST_QUESTIONS.participantCount,
    HOST_QUESTIONS.experience,
    HOST_QUESTIONS.organizerFeedback,
    HOST_QUESTIONS.hadTensions,
    "Snacks?",
  ]);
  expect(answers[1]!.answer).toEqual([expect.any(String), "Other: Rainy"]);
  expect(answers[3]!.answer).toBe("No");
});

test("a harvest's answers follow its questions", () => {
  const answers = formAnswers(
    { harvest: { takeaway: "Listen", feedBack: null, attractedRepelled: null, oneWord: "Warm", voiceNoteKey: null } },
    wording,
    [],
  );
  expect(answers.map((a) => a.answer)).toEqual(["Listen", null, null, "Warm"]);
});
