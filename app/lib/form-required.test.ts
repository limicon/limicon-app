import { describe, expect, test } from "vitest";

import { NO_ADDITIONS, readAdditions, type FormAdditions } from "./form-builder";
import { anyRequired, isRequired, missingAnswers, missingSessionAnswers, requiredToggles } from "./form-required";

const withRequired = (required: Record<string, boolean>, change: Partial<FormAdditions> = {}): FormAdditions => ({
  ...NO_ADDITIONS,
  required,
  ...change,
});

describe("Required field", () => {
  test("optional questions on every form have the checkbox, and Incident Report questions too", () => {
    expect(requiredToggles("host-session")).toEqual(["photo.label", "intention.label", "experience.label"]);
    expect(requiredToggles("harvest")).toContain("takeaway");
    const incident = requiredToggles("incident");
    expect(incident).toEqual(expect.arrayContaining(["contactBy", "leadUp", "preferences"]));
    // "What happened?" is always needed, and the private box is a box to tick.
    expect(incident).not.toContain("description");
    expect(incident).not.toContain("private");
  });

  test("questions start as the form comes, and admins can change either way", () => {
    expect(isRequired("harvest", NO_ADDITIONS, "takeaway")).toBe(false);
    expect(isRequired("incident", NO_ADDITIONS, "contactBy")).toBe(true);
    expect(isRequired("harvest", withRequired({ takeaway: true }), "takeaway")).toBe(true);
    expect(isRequired("incident", withRequired({ contactBy: false }), "contactBy")).toBe(false);
    expect(anyRequired("harvest", NO_ADDITIONS)).toBe(false);
    expect(anyRequired("harvest", withRequired({ oneWord: true }))).toBe(true);
  });

  test("only real changes to questions with the checkbox are kept", () => {
    const read = readAdditions("harvest", { hidden: [], slots: {}, required: { takeaway: true, oneWord: false, nonsense: true, feedBack: "yes" } });
    expect(read.required).toEqual({ takeaway: true });
  });

  test("a required question asked and left blank is a problem; one not asked, or hidden, isn't", () => {
    const additions = withRequired({ howItWent: true, tensionsDescription: true, organizerFeedback: true }, { hidden: ["organizerFeedback"] });
    expect(missingAnswers("host-feedback", additions, { howItWent: false, tensionsDescription: undefined, organizerFeedback: false })).toEqual({
      howItWent: "Answer this question.",
    });
    expect(missingAnswers("host-feedback", additions, { howItWent: true })).toEqual({});
  });

  test("Host a Session's required questions are named by the editor's fields", () => {
    const additions = withRequired({ "photo.label": true, "intention.label": true });
    expect(missingSessionAnswers(additions, { imageKey: "", intention: "  ", experience: [] })).toEqual({
      imageKey: "Add a photo.",
      intention: "Answer this question.",
    });
    expect(missingSessionAnswers(additions, { imageKey: "k", intention: "Rest", experience: [] })).toEqual({});
  });
});
