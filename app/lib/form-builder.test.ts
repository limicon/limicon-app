import { describe, expect, test } from "vitest";

import {
  checkAdditions,
  conditionSources,
  countAdditions,
  editorGroups,
  headingShown,
  asksForAdmins,
  kindsFor,
  readAddedAnswers,
  readAdditions,
  storedAnswers,
  valuesOf,
  visibility,
  type AddedQuestion,
  type FormAdditions,
} from "./form-builder";
import { wordingFor } from "./form-wording";

const question = (id: string, change: Partial<AddedQuestion> = {}): AddedQuestion => ({
  id,
  kind: "short",
  label: `Question ${id}`,
  help: "",
  required: false,
  options: [],
  ...change,
});

const pick = (id: string, change: Partial<AddedQuestion> = {}) =>
  question(id, {
    kind: "one",
    options: [
      { key: `${id}yes`, label: "Yes" },
      { key: `${id}no`, label: "No" },
    ],
    ...change,
  });

/** Posted form values, as FormData would give them. */
const posted = (values: Record<string, string | string[]>) => valuesOf(values);

describe("reading additions", () => {
  test("keeps only their shape: known slots, valid ids, and hidden keys of optional questions", () => {
    const read = readAdditions(
      "harvest",
      JSON.stringify({
        hidden: ["takeaway", "intro", "nonsense"],
        slots: {
          harvest: { questions: [question("aaaaaa1"), { id: "BAD id", kind: "short", label: "x" }, { id: "bbbbbb1", kind: "essay" }] },
          tension: { questions: [question("cccccc1")] },
        },
      }),
    );
    expect(read.hidden).toEqual(["takeaway"]);
    expect(Object.keys(read.slots)).toEqual(["harvest"]);
    expect(read.slots.harvest!.questions.map((q) => q.id)).toEqual(["aaaaaa1"]);
    expect(readAdditions("harvest", "not json")).toEqual({ hidden: [], slots: {}, deletedSections: [], required: {} });
  });

  test("keeps deleted Incident Report questions, but never What happened? or a choice", () => {
    const read = readAdditions("incident", { hidden: ["contactBy", "description", "contactBy.phone", "leadUp"], slots: {} });
    expect(read.hidden).toEqual(["contactBy", "leadUp"]);
    expect(countAdditions("incident", read)).toMatchObject({ hidden: 0, deleted: 2 });
    expect(countAdditions("harvest", readAdditions("harvest", { hidden: ["takeaway"] }))).toMatchObject({ hidden: 1, deleted: 0 });
  });

  test("a section can't depend on a deleted question, and a deleted question decides nothing", () => {
    const section = { id: "ssssss1", heading: "Phone follow-up", intro: "", showIf: { field: "contactBy", values: ["phone"] }, questions: [] };
    const additions = { hidden: ["contactBy"], slots: { followUp: { questions: [], sections: [section] } } };
    const wording = wordingFor("incident", null);
    expect(conditionSources("incident", additions, wording, "followUp", 0).map((s) => s.field)).not.toContain("contactBy");
    expect(checkAdditions("incident", additions, wording)).toMatchObject({ ok: false, errors: { "ssssss1.showIf": expect.any(String) } });
    expect(visibility("incident", additions, posted({ contactBy: "phone" })).has("ssssss1")).toBe(false);
  });
});

describe("checking additions", () => {
  const wording = wordingFor("host-feedback", null);

  test("a question needs its text, and a choice question needs distinct choices", () => {
    const result = checkAdditions(
      "host-feedback",
      {
        slots: {
          feedback: {
            questions: [
              question("aaaaaa1", { label: " " }),
              question("bbbbbb1", { kind: "many", options: [] }),
              pick("cccccc1", { options: [{ key: "dddddd1", label: "Yes" }, { key: "eeeeee1", label: "yes" }] }),
            ],
          },
        },
      },
      wording,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({
      "aaaaaa1.label": "Write the question.",
      "bbbbbb1.options": "Add at least one choice.",
      "eeeeee1.label": "This choice is already in the list.",
    });
  });

  test("a section can depend on built-in or added questions before it, never after", () => {
    const sections = (showIf: { field: string; values: string[] }) => ({
      slots: {
        feedback: { questions: [pick("aaaaaa1")], sections: [{ id: "ssssss1", heading: "More", intro: "", showIf, questions: [] }] },
        tension: { questions: [pick("bbbbbb1")] },
      },
    });
    expect(checkAdditions("host-feedback", sections({ field: "hadTensions", values: ["yes"] }), wording).ok).toBe(true);
    expect(checkAdditions("host-feedback", sections({ field: "added.aaaaaa1", values: ["aaaaaa1no"] }), wording).ok).toBe(true);

    const later = checkAdditions("host-feedback", sections({ field: "added.bbbbbb1", values: ["bbbbbb1yes"] }), wording);
    expect(later.ok || later.errors["ssssss1.showIf"]).toMatch(/comes later/);
    const none = checkAdditions("host-feedback", sections({ field: "hadTensions", values: [] }), wording);
    expect(none.ok || none.errors["ssssss1.showIf"]).toMatch(/at least one answer/);
    const gone = checkAdditions("host-feedback", sections({ field: "hadTensions", values: ["maybe"] }), wording);
    expect(gone.ok || gone.errors["ssssss1.showIf"]).toMatch(/one of them is gone/);
  });

  test("lists the questions a section can depend on, in wording admins set", () => {
    const additions = readAdditions("host-feedback", { slots: { feedback: { questions: [pick("aaaaaa1"), question("bbbbbb1")] } } });
    const sources = conditionSources("host-feedback", additions, { ...wording, hadTensions: "Any friction?" }, "feedback", 0);
    expect(sources.map((s) => s.field)).toEqual(["experience", "hadTensions", "added.aaaaaa1"]);
    expect(sources[1]!.label).toBe("Any friction?");
  });
});

describe("which sections show and which answers count", () => {
  const additions: FormAdditions = readAdditions("host-feedback", {
    slots: {
      feedback: {
        questions: [pick("aaaaaa1", { required: true })],
        sections: [
          { id: "ssssss1", heading: "Follow-up", intro: "", showIf: { field: "added.aaaaaa1", values: ["aaaaaa1yes"] }, questions: [pick("bbbbbb1")] },
          { id: "ssssss2", heading: "Deeper", intro: "", showIf: { field: "added.bbbbbb1", values: ["bbbbbb1yes"] }, questions: [question("cccccc1", { required: true })] },
        ],
      },
      tension: { questions: [question("dddddd1", { required: true })] },
    },
  });

  test("a section shows once its answer is chosen, and one depending on a hidden section stays hidden", () => {
    expect([...visibility("host-feedback", additions, posted({ hadTensions: "no" }))]).toEqual(["feedback"]);
    const all = posted({ hadTensions: "yes", "added.aaaaaa1": "aaaaaa1yes", "added.bbbbbb1": "bbbbbb1yes" });
    expect([...visibility("host-feedback", additions, all)]).toEqual(["feedback", "ssssss1", "ssssss2", "tension"]);
    const chain = posted({ "added.aaaaaa1": "aaaaaa1no", "added.bbbbbb1": "bbbbbb1yes" });
    expect(visibility("host-feedback", additions, chain).has("ssssss2")).toBe(false);
  });

  test("required questions need answers only where they show, and drafts need none", () => {
    expect(readAddedAnswers("host-feedback", additions, posted({ hadTensions: "no" })).errors).toEqual({ "added.aaaaaa1": "Choose one." });
    const shown = posted({ hadTensions: "yes", "added.aaaaaa1": "aaaaaa1yes", "added.bbbbbb1": "bbbbbb1yes" });
    expect(readAddedAnswers("host-feedback", additions, shown).errors).toEqual({
      "added.cccccc1": "Answer this question.",
      "added.dddddd1": "Answer this question.",
    });
    expect(readAddedAnswers("host-feedback", additions, posted({}), { draft: true }).errors).toEqual({});
  });

  test("keeps the question and choice wording with each answer, and drops answers to hidden questions", () => {
    const { answers } = readAddedAnswers(
      "host-feedback",
      additions,
      posted({ hadTensions: "no", "added.aaaaaa1": "aaaaaa1no", "added.bbbbbb1": "bbbbbb1yes", "added.dddddd1": "ignored" }),
    );
    expect(answers).toEqual([{ id: "aaaaaa1", question: "Question aaaaaa1", value: ["aaaaaa1no"], answer: "No" }]);
  });
});

describe("deleting built-in sections", () => {
  const none = { hidden: [], slots: {} };

  test("keeps only sections whose heading members see", () => {
    const read = readAdditions("host-session", { deletedSections: ["coHosts", "nope", "coHosts"] });
    expect(read.deletedSections).toEqual(["coHosts"]);
    expect(readAdditions("incident", { deletedSections: ["followUp"] }).deletedSections).toEqual([]);
    expect(readAdditions("session-content", { deletedSections: ["files"] }).deletedSections).toEqual([]);
    expect(countAdditions("host-session", read)).toMatchObject({ sectionsDeleted: 1 });
  });

  test("members see a heading until it's deleted, and the Incident Report has none", () => {
    expect(headingShown("host-session", none, "coHosts")).toBe(true);
    expect(headingShown("host-session", { ...none, deletedSections: ["coHosts"] }, "coHosts")).toBe(false);
    expect(headingShown("host-feedback", none, "tension")).toBe(true);
    for (const slot of ["followUp", "whenWhere", "people", "next"]) expect(headingShown("incident", none, slot)).toBe(false);
  });

  test("the editor shows the Incident Report's questions as one list after the top of the page", () => {
    expect(editorGroups("incident", none).map((g) => [g.heading, g.sections.length])).toEqual([["Top of the page", 1], [null, 6]]);
  });

  test("a section admins added breaks the list, and what follows starts again without a heading", () => {
    const additions = { ...none, slots: { kind: { questions: [], sections: [{ id: "ssssss1", heading: "Extra", intro: "", showIf: null, questions: [] }] } } };
    expect(editorGroups("incident", additions).map((g) => g.sections.map((s) => s.slot))).toEqual([
      [undefined],
      ["followUp", "whenWhere", "kind"],
      ["people", "happened", "next"],
    ]);
  });

  test("a deleted section's questions join the card before", () => {
    const groups = editorGroups("host-session", { ...none, deletedSections: ["coHosts", "where"] });
    expect(groups.map((g) => [g.heading, g.sections.map((s) => s.slot)])).toEqual([
      ["Top of the page", [undefined]],
      ["About the session", ["about", "coHosts"]],
      ["When", ["when", "where"]],
      ["Recording", ["recording"]],
      ["Limicon AI assistant", ["ai"]],
    ]);
  });
});

describe("Tag admins questions", () => {
  const admins = [
    { id: "11111111-1111-1111-1111-111111111111", name: "Lauren Lyman" },
    { id: "22222222-2222-2222-2222-222222222222", name: "Mae Lin" },
  ];
  const tagQuestion = question("aaaaaa1", { kind: "admins", label: "Is it about an admin?" });
  const incident: FormAdditions = { hidden: [], slots: { followUp: { questions: [tagQuestion], sections: [] } } };

  test("only the Incident Report offers and keeps them", () => {
    expect(kindsFor("incident").map((k) => k.value)).toContain("admins");
    expect(kindsFor("harvest").map((k) => k.value)).not.toContain("admins");
    expect(asksForAdmins("incident", incident)).toBe(true);
    const harvest = readAdditions("harvest", { hidden: [], slots: { harvest: { questions: [tagQuestion], sections: [] } } });
    expect(harvest.slots.harvest?.questions ?? []).toEqual([]);
  });

  test("refuses someone who isn't an admin now, since the report wouldn't be hidden from them", () => {
    const { answers, errors } = readAddedAnswers(
      "incident",
      incident,
      posted({ "added.aaaaaa1": [admins[1]!.id, "33333333-3333-3333-3333-333333333333"] }),
      { admins },
    );
    expect(answers).toEqual([]);
    expect(errors).toEqual({ "added.aaaaaa1": expect.stringContaining("no longer listed") });
  });

  test("keeps the admins tagged, with their names", () => {
    const { answers, errors } = readAddedAnswers("incident", incident, posted({ "added.aaaaaa1": [admins[1]!.id] }), { admins });
    expect(errors).toEqual({});
    expect(answers).toEqual([{ id: "aaaaaa1", question: "Is it about an admin?", value: [admins[1]!.id], answer: ["Mae Lin"], kind: "admins" }]);
    expect(storedAnswers(JSON.parse(JSON.stringify(answers)))).toEqual(answers);
  });

  test("a required one needs an admin tagged", () => {
    const required: FormAdditions = { hidden: [], slots: { followUp: { questions: [{ ...tagQuestion, required: true }], sections: [] } } };
    expect(readAddedAnswers("incident", required, posted({}), { admins }).errors).toEqual({ "added.aaaaaa1": "Choose at least one admin." });
  });
});
