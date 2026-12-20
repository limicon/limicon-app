import { describe, expect, test } from "vitest";

import { LONG_MAX, parseIncident, taggedAdmins, withTags, type IncidentAnswers } from "./incidents";

const NOW = new Date("2027-03-21T02:00:00Z");
const ZONE = "America/Toronto";

/** The fewest answers a report can have, with some changed or, when null, left out. */
function answers(changes: Record<string, string | string[] | null> = {}) {
  const form = new FormData();
  const fields: Record<string, string | string[] | null> = {
    contactBy: "email",
    occurredOn: "2027-03-20",
    place: "session",
    types: ["intimidation"],
    affected: "me",
    affectedRoles: ["participant"],
    othersRoles: ["host"],
    description: "They shouted at me.",
    resolutionAttempted: "no",
    resolved: "no",
    preferences: ["talk_first"],
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) for (const one of [value ?? []].flat()) form.append(name, one);
  return form;
}

const problems = (changes: Record<string, string | string[] | null>) => {
  const parsed = parseIncident(answers(changes), ZONE, NOW);
  return parsed.ok ? {} : parsed.errors;
};

describe("parseIncident", () => {
  test("reads a report with only the required answers", () => {
    expect(parseIncident(answers(), ZONE, NOW)).toMatchObject({
      ok: true,
      value: { occurredOn: "2027-03-20", occurredTime: null, occurredZone: ZONE, types: ["intimidation"], askedToStop: null, comments: null },
    });
  });

  test("names every required answer that's missing", () => {
    const parsed = parseIncident(new FormData(), ZONE, NOW);
    expect(parsed.ok ? [] : Object.keys(parsed.errors).sort()).toEqual([
      "affected", "affectedRoles", "contactBy", "description", "occurredOn", "othersRoles", "place",
      "preferences", "resolutionAttempted", "resolved", "types",
    ]);
  });

  test("needs a real date that isn't in the future where the reporter is", () => {
    for (const occurredOn of ["2027-02-30", "soon", "0027-03-20", "2027-03-21"]) expect(problems({ occurredOn })).toHaveProperty("occurredOn");
    // It's already the 21st in London.
    expect(parseIncident(answers({ occurredOn: "2027-03-21" }), "Europe/London", NOW).ok).toBe(true);
    expect(problems({ occurredTime: "25:00" })).toHaveProperty("occurredTime");
    expect(problems({ occurredTime: "15:30" })).toEqual({});
  });

  test("needs a phone number only to follow up by phone, and otherwise drops it", () => {
    expect(problems({ contactBy: "phone", phone: " " })).toHaveProperty("phone");
    expect(problems({ contactBy: "phone", phone: "555 0100" })).toEqual({});
    expect(parseIncident(answers({ phone: "555 0100" }), ZONE, NOW)).toMatchObject({ value: { phone: null } });
  });

  test("Other needs something written beside it", () => {
    expect(problems({ place: "other" })).toHaveProperty("place");
    expect(problems({ place: "other", placeOther: "On Miro" })).toEqual({});
    expect(problems({ types: null, typesOtherOn: "on" })).toHaveProperty("types");
    expect(problems({ types: null, typesOtherOn: "on", typesOther: "Spam" })).toEqual({});
  });

  test("nobody else involved can't be chosen with someone's role", () => {
    expect(problems({ othersRoles: ["nobody"] })).toEqual({});
    expect(problems({ othersRoles: ["host", "nobody"] })).toHaveProperty("othersRoles");
  });

  test("roles are what people were doing there, so nobody hosts or takes part in a session in Community or a chat", () => {
    for (const place of ["community", "chat"]) {
      for (const role of ["host", "participant"]) {
        expect(problems({ place, affectedRoles: [role], othersRoles: [role] })).toEqual({
          affectedRoles: expect.any(String),
          othersRoles: expect.any(String),
        });
      }
      expect(problems({ place, affectedRoles: ["member"], othersRoles: ["nobody"] })).toEqual({});
    }
    for (const place of ["session", "around_session", "in_person"]) expect(problems({ place, affectedRoles: ["host"] })).toEqual({});
    expect(problems({ place: "other", placeOther: "On Miro", affectedRoles: ["host"] })).toEqual({});
  });

  test("ignores choices that aren't offered", () => {
    expect(problems({ affected: "everyone", types: ["made_up"] })).toEqual({ affected: expect.any(String), types: expect.any(String) });
  });

  test("refuses text that's too long, counting a line break once", () => {
    expect(problems({ description: "x".repeat(LONG_MAX + 1) })).toHaveProperty("description");
    expect(problems({ description: `${"x\r\n".repeat(LONG_MAX / 2 - 1)}xx` })).toEqual({});
  });
});

describe("parseIncident without the questions admins deleted", () => {
  const deletable = [
    "contactBy", "occurredOn", "occurredTime", "place", "placeDetails", "types", "affected", "affectedNames", "affectedRoles",
    "othersNames", "othersRoles", "witnesses", "private", "leadUp", "askedToStop", "actionTaken", "evidence",
    "resolutionAttempted", "resolved", "preferences", "comments",
  ];

  test("needs only What happened? once every other question is deleted, and keeps nothing for the rest", () => {
    const form = answers({ phone: "555 0100", placeOther: "Miro", typesOtherOn: "on", typesOther: "Spam", leadUp: "Before", private: "on" });
    const parsed = parseIncident(form, ZONE, NOW, { removed: deletable });
    expect(parsed).toMatchObject({
      ok: true,
      value: {
        contactBy: null, phone: null, occurredOn: null, occurredTime: null, place: null, placeOther: null, types: [], typesOther: null,
        affected: null, affectedRoles: [], othersRoles: [], leadUp: null, resolutionAttempted: null, resolved: null, preferences: [],
        private: false, description: "They shouted at me.",
      },
    });
    const empty = parseIncident(new FormData(), ZONE, NOW, { removed: deletable });
    expect(empty.ok ? [] : Object.keys(empty.errors)).toEqual(["description"]);
  });

  test("a deleted required question isn't needed, while the rest still are", () => {
    const parsed = parseIncident(answers({ contactBy: null, preferences: null, resolved: null }), ZONE, NOW, { removed: ["contactBy", "preferences"] });
    expect(parsed.ok ? [] : Object.keys(parsed.errors)).toEqual(["resolved"]);
  });

  test("roles are offered for any place once Where? is deleted", () => {
    expect(parseIncident(answers({ place: null, affectedRoles: ["host"] }), ZONE, NOW, { removed: ["place"] }).ok).toBe(true);
  });
});

describe("withTags", () => {
  const value = (changes: Record<string, string | string[] | null> = {}) => {
    const parsed = parseIncident(answers(changes), ZONE, NOW);
    if (!parsed.ok) throw new Error("Should be valid");
    return parsed.value;
  };
  const lin = { id: "11111111-1111-1111-1111-111111111111", name: "Lin" };
  const mae = { id: "22222222-2222-2222-2222-222222222222", name: "Mae" };
  const tags = (others: IncidentAnswers["othersMentions"], witnesses: IncidentAnswers["witnessMentions"] = []) =>
    ({ affectedMentions: [], othersMentions: others, witnessMentions: witnesses });

  test("a report is private only when the box is ticked", () => {
    expect(value().private).toBe(false);
    expect(value({ private: "on" }).private).toBe(true);
  });

  test("an ordinary report keeps its tags and is hidden from nobody", () => {
    expect(withTags(value(), tags([lin]))).toMatchObject({ ok: true, value: { othersMentions: [lin], hiddenFrom: [] } });
  });

  test("a private report is hidden from everyone it tags, each once", () => {
    expect(withTags(value({ private: "on" }), tags([lin, mae], [lin]))).toMatchObject({ ok: true, value: { hiddenFrom: [lin.id, mae.id] } });
  });

  test("a private report needs someone tagged", () => {
    expect(withTags(value({ private: "on" }), tags([]))).toMatchObject({ ok: false, errors: { private: expect.any(String) } });
  });

  test("admins tagged in a Tag admins question are hidden from it, private or not", () => {
    const admins = taggedAdmins([
      { id: "q1", question: "Is it about an admin?", value: [mae.id], answer: ["Mae"], kind: "admins" },
      { id: "q2", question: "Anything else?", value: [lin.id], answer: lin.id },
    ]);
    expect(admins).toEqual([mae.id]);
    expect(withTags(value(), tags([lin]), admins)).toMatchObject({ ok: true, value: { hiddenFrom: [mae.id] } });
    expect(withTags(value({ private: "on" }), tags([lin]), admins)).toMatchObject({ ok: true, value: { hiddenFrom: [lin.id, mae.id] } });
    // Tagging an admin there is enough for the private box.
    expect(withTags(value({ private: "on" }), tags([]), admins)).toMatchObject({ ok: true, value: { hiddenFrom: [mae.id] } });
  });
});

describe("questions admins made required or optional", () => {
  test("a question needed by default can be left out once optional, and an optional one can be needed", () => {
    const needed = (key: string) => key === "leadUp";
    const parsed = parseIncident(answers({ contactBy: null, leadUp: null }), ZONE, NOW, { needed });
    expect(parsed).toMatchObject({ ok: false, errors: { leadUp: "Answer this question." } });
    expect(parsed.ok ? {} : parsed.errors).not.toHaveProperty("contactBy");
    expect(parseIncident(answers({ contactBy: null, leadUp: "We argued." }), ZONE, NOW, { needed })).toMatchObject({ ok: true, value: { contactBy: null } });
  });

  test("the date and time follow the setting", () => {
    expect(parseIncident(answers({ occurredOn: null }), ZONE, NOW, { needed: () => false })).toMatchObject({ ok: true, value: { occurredOn: null } });
    expect(parseIncident(answers({ occurredTime: null }), ZONE, NOW, { needed: (key) => key === "occurredTime" })).toMatchObject({
      ok: false,
      errors: { occurredTime: expect.any(String) },
    });
  });
});
