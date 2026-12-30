import { describe, expect, test } from "vitest";

import { alertsFor, needsYou, nextTime, parseTime, readAlertSettings, timeValue, updateDoc, UPDATE_TIMES_MAX, type Update } from "./admin-alerts";
import { richTextToPlain } from "./rich-text";

const form = (values: Record<string, string[]>) => ({ get: (k: string) => values[k]?.[0] ?? null, getAll: (k: string) => values[k] ?? [] });
const all = new Set(["admin", "orders", "inbox"]);

describe("what someone can be emailed about", () => {
  test("follows their roles: tasks for everyone, and the rest for whoever sees that page", () => {
    const keys = (...p: string[]) => alertsFor(new Set(p)).map((a) => a.key);
    expect(keys("website")).toEqual(["task_assigned", "task_tagged", "task_comment", "task_completed", "task_due"]);
    expect(keys("orders")).toContain("ticket_sold");
    expect(keys("inbox")).toContain("inbox_new");
    expect(keys("inbox")).not.toContain("incident_new");
    expect(keys("admin")).toHaveLength(11);
    // Discussions belong to the Organizing Team, not to every admin.
    expect(keys("admin", "inbox").some((k) => k.startsWith("discussion"))).toBe(false);
    expect(keys("admin", "organizing")).toHaveLength(14);
  });

  test("the form drops what their roles don't cover", () => {
    expect(readAlertSettings(form({ delivery: ["each"], alert: ["task_due", "incident_new", "made_up"] }), new Set(["website"])))
      .toEqual({ ok: true, settings: { scheduled: false, alerts: ["task_due"], times: [] } });
  });

  test("the phone's choices are read only from a form that showed them", () => {
    const read = (values: Record<string, string[]>) => readAlertSettings(form({ delivery: ["each"], ...values }), new Set(["website"]));
    expect(read({ phoneShown: ["1"], phoneAlert: ["task_due", "incident_new"] })).toMatchObject({ settings: { alerts: [], phone: ["task_due"] } });
    expect(read({ phoneShown: ["1"] })).toMatchObject({ settings: { phone: [] } });
    expect(read({ phoneAlert: ["task_due"] })).not.toHaveProperty("settings.phone");
  });
});

describe("scheduled times", () => {
  test("are read once each, in order, from one up to ten", () => {
    expect(readAlertSettings(form({ delivery: ["scheduled"], time: ["17:30", "09:00", "17:30"] }), all)).toMatchObject({ ok: true, settings: { scheduled: true, times: [540, 1050] } });
    expect(readAlertSettings(form({ delivery: ["scheduled"], time: [""] }), all)).toMatchObject({ ok: false, error: "Choose at least one time." });
    expect(readAlertSettings(form({ delivery: ["scheduled"], time: ["25:00"] }), all)).toMatchObject({ ok: false });
    const many = Array.from({ length: UPDATE_TIMES_MAX + 1 }, (_, i) => timeValue(i * 60));
    expect(readAlertSettings(form({ delivery: ["scheduled"], time: many }), all)).toMatchObject({ ok: false, error: "Choose up to 10 times." });
    expect(readAlertSettings(form({ delivery: ["scheduled"], time: many.slice(1) }), all)).toMatchObject({ ok: true });
  });

  test("another starts an hour after the last, skipping any taken", () => {
    expect([parseTime("00:00"), parseTime("23:59"), parseTime("9:00")]).toEqual([0, 1439, null]);
    expect(timeValue(545)).toBe("09:05");
    expect(nextTime([])).toBe(540);
    expect(nextTime([540])).toBe(600);
    expect(nextTime([600, 540])).toBe(660);
    expect(nextTime([1430])).toBe(50);
  });
});

test("an update lists its sections in order without the empty ones, counts everything and names the first few of each", () => {
  const ongoing = { title: "Your open tasks", count: 3, items: ["Book the hall", "Call Ada"], path: "/admin/tasks" };
  const fresh = { title: "Incident reports to address", count: 1, items: [], path: "/admin/incidents" };
  const task = (name: string) => ({ title: null, count: 1, items: [name], path: "/admin/tasks" });
  const empty: Update = { Overdue: [], "Due Soon": [], New: [], Ongoing: [] };
  const plain = (update: Update) => richTextToPlain({ type: "doc", content: updateDoc(update, "https://x.test") } as never);
  const full: Update = { Ongoing: [ongoing], New: [fresh], "Due Soon": [task("Print signs")], Overdue: [task("Order badges")] };
  expect(needsYou(full)).toBe("6 things need you");
  expect(needsYou({ ...empty, New: [fresh] })).toBe("1 thing needs you");
  const text = plain(full);
  const order = ["Overdue (1)", "Order badges", "Due Soon (1)", "Print signs", "New (1)", "Incident reports to address (1)", "Ongoing (3)", "Your open tasks (3)"].map((words) => text.indexOf(words));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(plain({ ...empty, Ongoing: [ongoing] })).toMatch(/^Ongoing \(3\)/);
  expect(plain({ ...empty, New: [fresh] })).not.toMatch(/Overdue|Due Soon|Ongoing/);
  expect(text).toContain("Your open tasks (3)");
  expect(text).toContain("Call Ada");
  expect(text).toContain("and 1 more");
  expect(text).toContain("https://x.test/admin/incidents");
});
