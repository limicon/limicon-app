import { describe, expect, test } from "vitest";

import { FEEDBACK_KINDS, HOST_QUESTIONS } from "./feedback";
import {
  checkWordingForm,
  FORM_IDS,
  formClosedPath,
  formItems,
  FORMS,
  goneItems,
  isDeletable,
  readShown,
  relabel,
  WORDING_MAX,
  withEdition,
  wordingFor,
} from "./form-wording";
import { INCIDENT_QUESTIONS, OTHERS_ROLE_OPTIONS, TYPE_OPTIONS } from "./incidents";

const formOf = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

describe("the forms' wording", () => {
  test("every text in a form has a key of its own and some wording", () => {
    for (const id of FORM_IDS) {
      const keys = formItems(id).map((item) => item.key);
      expect(new Set(keys).size, id).toBe(keys.length);
      for (const item of formItems(id)) expect(item.text.trim(), `${id} ${item.key}`).not.toBe("");
    }
  });

  test("starts from the wording that ships with the app, questions and choices included", () => {
    const host = wordingFor("host-feedback", null);
    expect(host.intro).toBe(FEEDBACK_KINDS.host.intro);
    expect(host.hadTensions).toBe(HOST_QUESTIONS.hadTensions);
    const incident = wordingFor("incident", {});
    for (const [key, text] of Object.entries(INCIDENT_QUESTIONS)) expect(incident[key], key).toBe(text);
    expect(relabel(TYPE_OPTIONS, incident, "types")).toEqual(TYPE_OPTIONS);
    expect(relabel(OTHERS_ROLE_OPTIONS, incident, "role")).toEqual(OTHERS_ROLE_OPTIONS);
  });

  test("saved wording replaces the original, and saved text for keys the form no longer has is dropped", () => {
    const wording = wordingFor("harvest", { takeaway: "What stays with you?", gone: "Old question", oneWord: "  " });
    expect(wording.takeaway).toBe("What stays with you?");
    expect(wording.oneWord).toBe(wordingFor("harvest", null).oneWord);
    expect(wording).not.toHaveProperty("gone");
    expect(relabel([{ key: "me", label: "Me" }], wordingFor("incident", { "affected.me": "Myself" }), "affected")).toEqual([{ key: "me", label: "Myself" }]);
  });

  test("fills in the edition", () => {
    expect(withEdition("Only members of {edition} can co-host.", "Limicon 2027")).toBe("Only members of Limicon 2027 can co-host.");
  });

  test("keeps only what differs from the original, and refuses blanks and overlong text", () => {
    const original = wordingFor("harvest", null);
    const kept = checkWordingForm("harvest", formOf({ ...original, takeaway: " A new question \r\non two lines " }));
    expect(kept).toEqual({ ok: true, changed: { takeaway: "A new question \non two lines" } });

    const refused = checkWordingForm("harvest", formOf({ ...original, feedBack: "   ", oneWord: "x".repeat(WORDING_MAX + 1) }));
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(Object.keys(refused.errors).sort()).toEqual(["feedBack", "oneWord"]);
      expect(refused.input.takeaway).toBe(original.takeaway);
    }
  });

  test("a text missing from the post keeps its original", () => {
    expect(checkWordingForm("incident", formOf({}))).toEqual({ ok: true, changed: {} });
  });
});

describe("showing and hiding a form", () => {
  test("every form but Host a Session says when members see it, since only it can't be hidden", () => {
    expect(FORM_IDS.filter((id) => !FORMS[id].whenShown)).toEqual(["host-session", "contact", "co-creation"]);
  });

  test("the editor's Show choice is read from its checkbox-style field", () => {
    expect(readShown(formOf({ shown: "on" }))).toBe(true);
    expect(readShown(formOf({}))).toBe(false);
  });

  test("a hidden form's address goes to Home, naming the form", () => {
    expect(formClosedPath("incident")).toBe("/members?closed=incident");
    expect(formClosedPath("sign up")).toBe("/members?closed=sign%20up");
  });
});

describe("deleting Incident Report questions", () => {
  test("every question but What happened? can be deleted, the phone number with how to follow up, and only the Incident Report's", () => {
    const keys = new Set(formItems("incident").map((item) => item.key));
    for (const [question, parts] of Object.entries(FORMS.incident.deletable!)) {
      expect(keys.has(question), question).toBe(true);
      for (const part of parts) expect(keys.has(part), `${question} ${part}`).toBe(true);
    }
    for (const key of Object.keys(INCIDENT_QUESTIONS)) expect(isDeletable("incident", key), key).toBe(key !== "description" && key !== "phone");
    for (const id of FORM_IDS.filter((id) => id !== "incident")) expect(FORMS[id].deletable, id).toBeUndefined();
  });

  test("a question takes its hint and choices with it", () => {
    const gone = goneItems("incident", ["contactBy", "askedToStop"]);
    expect([...gone].sort()).toEqual(
      ["askedToStop", "askedToStop.continued", "askedToStop.help", "askedToStop.not_asked", "askedToStop.stopped", "askedToStop.unsure",
        "contactBy", "contactBy.email", "contactBy.none", "contactBy.phone", "phone"].sort(),
    );
  });

  test("a hint or choice shared by several questions goes once they're all deleted", () => {
    expect(goneItems("incident", ["affectedRoles"]).has("roles.help")).toBe(false);
    expect(goneItems("incident", ["affectedRoles"]).has("role.host")).toBe(false);
    const both = goneItems("incident", ["affectedRoles", "othersRoles"]);
    expect(both.has("roles.help") && both.has("role.host") && both.has("role.nobody")).toBe(true);
    expect(goneItems("incident", ["affectedNames", "othersNames"]).has("people.tags")).toBe(false);
    expect(goneItems("incident", ["affectedNames", "othersNames", "witnesses"]).has("people.tags")).toBe(true);
    expect(goneItems("incident", ["resolved"]).has("yesNo.yes")).toBe(false);
  });

  test("on other forms only the hidden questions themselves go", () => {
    expect([...goneItems("harvest", ["takeaway"])]).toEqual(["takeaway"]);
  });
});
