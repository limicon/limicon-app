import { describe, expect, test } from "vitest";

import { checkComment, checkTaskForm, dueState, dueUrgency, formatDay, parseDueDate, splitByOwner, taskAccess, taskOwners, todayIn } from "./tasks";

const form = (entries: [string, string][]) => {
  const data = new FormData();
  for (const [k, v] of entries) data.append(k, v);
  return data;
};

describe("tasks", () => {
  const allowed = new Set(["ada", "bo"]);

  test("a task with no one chosen is the viewer's own, and only people with roles can be chosen", () => {
    expect(checkTaskForm(form([["title", "  Book the hall "]]), allowed, "me")).toEqual({
      ok: true,
      task: { title: "Book the hall", people: ["me"], dueOn: null },
    });
    expect(checkTaskForm(form([["title", "Book"], ["person", "ada"], ["person", "stranger"], ["person", "ada"], ["person", "bo"], ["dueOn", "2027-01-05"]]), allowed, "me")).toEqual({
      ok: true,
      task: { title: "Book", people: ["ada", "bo"], dueOn: "2027-01-05" },
    });
  });

  test("a team can be responsible with nobody named, and a form that didn't offer teams says so", () => {
    expect(checkTaskForm(form([["title", "Book"], ["teams", "1"], ["team", "tech"], ["team", "made-up"]]), allowed, "me")).toEqual({
      ok: true, task: { title: "Book", people: [], teams: ["tech"], dueOn: null },
    });
    expect(checkTaskForm(form([["title", "Book"], ["teams", "1"]]), allowed, "me")).toMatchObject({ task: { people: ["me"], teams: [] } });
    expect(checkTaskForm(form([["title", "Book"], ["team", "tech"]]), allowed, "me")).toMatchObject({ task: { people: ["me"], teams: undefined } });
  });

  test("a subject is one of the contact form's or none, and a form that didn't offer it says so", () => {
    const topic = (...fields: [string, string][]) => {
      const checked = checkTaskForm(form([["title", "Book"], ...fields]), allowed, "me");
      return checked.ok && checked.task.topic;
    };
    expect([topic(["topic", "hosting"]), topic(["topic", ""]), topic(["topic", "made-up"]), topic()]).toEqual(["hosting", null, undefined, undefined]);
  });

  test("a task needs a name of reasonable length and a real due date", () => {
    expect(checkTaskForm(form([["title", " "]]), allowed, "me")).toEqual({ ok: false, errors: { title: "Give the task a name." } });
    expect(checkTaskForm(form([["title", "x".repeat(201)]]), allowed, "me")).toMatchObject({ ok: false, errors: { title: expect.stringContaining("200") } });
    expect(checkTaskForm(form([["title", "Book"], ["dueOn", "2027-02-30"]]), allowed, "me")).toMatchObject({ ok: false, errors: { dueOn: expect.any(String) } });
    expect(parseDueDate("")).toBeNull();
    expect(parseDueDate("tomorrow")).toBe("bad");
    expect(parseDueDate("2028-02-29")).toBe("2028-02-29");
  });

  test("comments need words, except the optional note on completing", () => {
    expect(checkComment("  done  ")).toEqual({ ok: true, body: "done" });
    expect(checkComment(" ")).toEqual({ ok: false, error: "Write a comment first." });
    expect(checkComment(" ", true)).toEqual({ ok: true, body: "" });
    expect(checkComment("x".repeat(4001), true).ok).toBe(false);
  });

  test("due dates read as overdue, today or later in the viewer's own day", () => {
    expect(dueState(null, "2026-12-16")).toBeNull();
    expect(dueState("2026-12-15", "2026-12-16")).toBe("overdue");
    expect(dueState("2026-12-16", "2026-12-16")).toBe("today");
    expect(dueState("2026-12-17", "2026-12-16")).toBe("later");
    expect(dueUrgency(null, "2026-12-31")).toBeNull();
    expect(dueUrgency("2026-12-30", "2026-12-31")).toBe("overdue");
    expect(dueUrgency("2026-12-31", "2026-12-31")).toBe("soon");
    expect(dueUrgency("2027-01-01", "2026-12-31")).toBe("soon");
    expect(dueUrgency("2027-01-02", "2026-12-31")).toBeNull();
    // 03:00 UTC on the 17th is still the 16th in Los Angeles.
    expect(todayIn("America/Los_Angeles", new Date("2026-12-17T03:00:00Z"))).toBe("2026-12-16");
    expect(formatDay("2026-12-16")).toBe("Dec 16, 2026");
  });
});

describe("task access", () => {
  test("Admins see all tasks and email tasks; inbox roles see email tasks; other roles neither", () => {
    expect(taskAccess(new Set(["admin"]))).toEqual({ isAdmin: true, canInbox: true });
    expect(taskAccess(new Set(["inbox"]))).toEqual({ isAdmin: false, canInbox: true });
    expect(taskAccess(new Set(["website"]))).toEqual({ isAdmin: false, canInbox: false });
  });

  describe("who a task belongs to", () => {
    const everyone = [
      { id: "ada", teams: ["organizing"] },
      { id: "bo", teams: ["organizing", "tech"] },
      { id: "cy", teams: [] },
      { id: "di", teams: ["tech"] },
    ];
    const person = (id: string) => ({ id, name: id.toUpperCase() });
    const task = (people: string[], teams: string[] = []) => ({ people: people.map(person), teams });

    test("names a team when it was chosen, or when every one of its people is named", () => {
      expect(taskOwners(task([], ["tech"]), everyone)).toEqual({ teams: ["tech"], people: [] });
      expect(taskOwners(task(["ada", "bo", "cy"]), everyone)).toEqual({ teams: ["organizing"], people: [person("cy")] });
      expect(taskOwners(task(["ada", "bo", "di"]), everyone)).toEqual({ teams: ["organizing", "tech"], people: [] });
    });

    test("keeps names when part of a team is named, or the team has only one person", () => {
      expect(taskOwners(task(["ada", "cy"]), everyone)).toEqual({ teams: [], people: [person("ada"), person("cy")] });
      expect(taskOwners(task(["di"]), [{ id: "di", teams: ["tech"] }])).toEqual({ teams: [], people: [person("di")] });
    });

    test("splits tasks into those for people by name and those a team has", () => {
      const named = task(["ada", "cy"]);
      const chosen = task([], ["organizing"]);
      const whole = task(["ada", "bo"]);
      expect(splitByOwner([named, chosen, whole], everyone)).toEqual({ individual: [named], team: [chosen, whole] });
    });
  });
});
