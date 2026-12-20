import { describe, expect, test } from "vitest";

import { checkCustomFormDetails, customFormPath, customFormSlug } from "./custom-forms";
import { CUSTOM, CUSTOM_SLOT, readAddedAnswers, readAdditions, visibility, type FormAdditions } from "./form-builder";

const posted = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

describe("a new form's title and text", () => {
  test("are trimmed, and the text may be left out", () => {
    expect(checkCustomFormDetails(posted({ title: "  Volunteer sign-up ", intro: "" }))).toEqual({
      ok: true,
      value: { title: "Volunteer sign-up", intro: "" },
    });
  });

  test("need a title of at most 120 characters", () => {
    expect(checkCustomFormDetails(posted({ title: "  " }))).toMatchObject({ ok: false, errors: { title: "Give the form a title." } });
    expect(checkCustomFormDetails(posted({ title: "x".repeat(121) }))).toMatchObject({ ok: false, errors: { title: expect.stringContaining("120") } });
  });

  test("keep the text to 2,000 characters", () => {
    expect(checkCustomFormDetails(posted({ title: "A form", intro: "x".repeat(2001) }))).toMatchObject({
      ok: false,
      errors: { intro: "Keep this to 2,000 characters." },
    });
  });
});

test("a new form's address comes from its title", () => {
  expect(customFormSlug("Volunteer Sign-up!")).toBe("volunteer-sign-up");
  expect(customFormSlug("2027 survey")).toBe("form-2027-survey");
  expect(customFormSlug("Volunteer sign-up", 2)).toBe("volunteer-sign-up-2");
  expect(customFormPath("volunteer-sign-up")).toBe("/members/forms/volunteer-sign-up");
});

describe("a form made from scratch", () => {
  const additions: FormAdditions = {
    hidden: [],
    slots: {
      [CUSTOM_SLOT]: {
        questions: [
          { id: "q00000001", kind: "one", label: "Can you help?", help: "", required: true, options: [{ key: "c00000001", label: "Yes" }, { key: "c00000002", label: "No" }] },
        ],
        sections: [
          {
            id: "s00000001",
            heading: "When",
            intro: "",
            showIf: { field: "added.q00000001", values: ["c00000001"] },
            questions: [{ id: "q00000002", kind: "short", label: "Which days?", help: "", required: true, options: [] }],
          },
        ],
      },
    },
  };
  const values = (record: Record<string, string>) => ({ getAll: (name: string) => (record[name] ? [record[name]] : []) });

  test("keeps only its one slot, and nothing hidden", () => {
    expect(readAdditions(CUSTOM, { ...additions, hidden: ["intro"], slots: { ...additions.slots, other: additions.slots[CUSTOM_SLOT] } })).toEqual({ ...additions, deletedSections: [], required: {} });
  });

  test("shows a section only after the answer it depends on", () => {
    expect(visibility(CUSTOM, additions, values({ "added.q00000001": "c00000002" }))).toEqual(new Set([CUSTOM_SLOT]));
    expect(visibility(CUSTOM, additions, values({ "added.q00000001": "c00000001" }))).toEqual(new Set([CUSTOM_SLOT, "s00000001"]));
  });

  test("needs answers only to the required questions members were shown", () => {
    expect(readAddedAnswers(CUSTOM, additions, values({ "added.q00000001": "c00000002" }))).toEqual({
      answers: [{ id: "q00000001", question: "Can you help?", value: ["c00000002"], answer: "No" }],
      errors: {},
    });
    expect(readAddedAnswers(CUSTOM, additions, values({ "added.q00000001": "c00000001" })).errors).toEqual({ "added.q00000002": "Answer this question." });
  });
});
