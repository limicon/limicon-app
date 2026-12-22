import { describe, expect, test } from "vitest";

import { incidentRows, occurred } from "./incident-answers";
import type { IncidentAnswers } from "./incidents";

/** A report that answers only What happened?, as one can once admins delete the other questions. */
const bare: IncidentAnswers & { reporterEmail: string | null } = {
  contactBy: null, phone: null, occurredOn: null, occurredTime: null, occurredZone: "America/Toronto", place: null, placeOther: null, placeDetails: null,
  types: [], typesOther: null, affected: null, affectedNames: null, affectedRoles: [], othersNames: null, othersRoles: [], witnesses: null,
  description: "They shouted.", leadUp: null, askedToStop: null, actionTaken: null, evidence: null, resolutionAttempted: null, resolved: null,
  preferences: [], comments: null, affectedMentions: [], othersMentions: [], witnessMentions: [], private: false, hiddenFrom: [], reporterEmail: "ada@example.org",
};
const answersIn = (changes: Partial<typeof bare>) => incidentRows({ ...bare, ...changes }).map((row) => row.answer);

describe("when an incident happened", () => {
  test("reads as the reporter entered it, whatever zone the reader or server is in", () => {
    expect(occurred({ occurredOn: "2027-03-20", occurredTime: "23:30", occurredZone: "America/Toronto" })).toMatch(/^Mar 20, 2027, 11:30\sPM \(.+\)$/);
    expect(occurred({ occurredOn: "2027-03-20", occurredTime: null, occurredZone: "Pacific/Auckland" })).toBe("Mar 20, 2027");
  });
  test("can be only a time, or nothing", () => {
    expect(occurred({ occurredOn: null, occurredTime: "09:05", occurredZone: "UTC" })).toMatch(/^9:05\sAM \(/);
    expect(occurred({ occurredOn: null, occurredTime: null, occurredZone: "UTC" })).toBeNull();
  });
});

describe("a report as questions and answers", () => {
  test("leaves out what wasn't asked or answered", () => {
    expect(answersIn({})).toEqual(["They shouted."]);
  });
  test("always says how to reach the reporter, with their account's email beside another choice", () => {
    expect(answersIn({ contactBy: "email" })[0]).toBe("Email: ada@example.org");
    expect(answersIn({ contactBy: "phone", phone: "555 0100" })[0]).toEqual(["Phone: 555 0100", "Account email: ada@example.org"]);
    expect(answersIn({ contactBy: "none" })[0]).toEqual(["Please don't contact me unless you need to", "Account email: ada@example.org"]);
    // Their account may be gone by the time it's read.
    expect(answersIn({ contactBy: "email", reporterEmail: null })[0]).toBe("Email");
  });
  test("puts what someone wrote beside Other, and keeps a choice that's no longer offered", () => {
    expect(answersIn({ types: ["stalking", "retired_choice"], typesOther: "Spitting" })[0]).toEqual(["Stalking", "retired_choice", "Other: Spitting"]);
    expect(answersIn({ place: "other", placeOther: "The car park" })[0]).toBe("Other: The car park");
  });
  test("keeps tags with the names they're in, and ends with the questions admins added", () => {
    const rows = incidentRows({
      ...bare, othersNames: "@Bo Diaz", othersMentions: [{ id: "b", name: "Bo Diaz" }], added: [{ id: "extra1", question: "Which room?", value: ["Blue"], answer: "Blue" }],
    });
    expect(rows[0]).toMatchObject({ answer: "@Bo Diaz", mentions: [{ id: "b", name: "Bo Diaz" }] });
    expect(rows.at(-1)).toEqual({ question: "Which room?", answer: "Blue" });
  });
});
