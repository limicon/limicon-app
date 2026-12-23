import { describe, expect, test } from "vitest";

import { checkSessionForm, nextSeriesDate, notRecordedByHost, readSessionForm, repeatRows, sessionHasEnded, sessionToFormInput, type SessionFormInput } from "./session-form";

const complete: SessionFormInput = {
  title: "Thresholds and transitions",
  description: "We talk about the in-between.",
  intention: "", imageKey: "",
  sessionTypes: ["dialog"],
  experience: ["ok_to_listen"],
  date: "2027-03-17",
  start: "12:00",
  lengthMinutes: "90",
  timeZone: "America/Toronto",
  meetingLink: "https://zoom.us/j/123",
  city: "",
  venueNote: "",
  recorded: "yes",
  recordingAudience: "members",
  aiAllowed: "no",
  aiPermissions: [],
  coHosts: [],
  repeat: "",
  repeatUntil: "",
  repeatNoEnd: false,
  extraDates: [],
  extraStarts: [], sameDetails: true, repeatTitles: [], repeatDescriptions: [], yearRound: true,
};

const draft = (input: Partial<SessionFormInput>) =>
  checkSessionForm({ ...emptyForm(), ...input }, { publish: false });

function emptyForm(): SessionFormInput {
  return {
    title: "", description: "", intention: "", imageKey: "", sessionTypes: [], experience: [],
    date: "", start: "", lengthMinutes: "", timeZone: "America/Toronto", meetingLink: "",
    city: "", venueNote: "", recorded: "",
    recordingAudience: "", aiAllowed: "", aiPermissions: [], coHosts: [], repeat: "", repeatUntil: "", repeatNoEnd: false, extraDates: [], extraStarts: [], sameDetails: true, repeatTitles: [], repeatDescriptions: [], yearRound: false,
  };
}

describe("checkSessionForm", () => {
  test("publishes a complete session, ending after its length", () => {
    const result = checkSessionForm(complete, { publish: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.values.startsAt?.toISOString()).toBe("2027-03-17T16:00:00.000Z");
    expect(result.values.endsAt?.toISOString()).toBe("2027-03-17T17:30:00.000Z");
    expect(result.values.privacy).toBe("members");
  });

  test("saves a draft with only a title", () => {
    const result = draft({ title: "An idea" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.values.startsAt).toBeNull();
  });

  test("keeps an uploaded photo's key, and refuses anything else", () => {
    const key = "3f2a1b4c-0000-4000-8000-000000000001.jpg";
    expect(draft({ title: "An idea", imageKey: key })).toMatchObject({ ok: true, values: { imageKey: key } });
    expect(draft({ title: "An idea" })).toMatchObject({ ok: true, values: { imageKey: null } });
    expect(draft({ title: "An idea", imageKey: "https://example.org/a.jpg" })).toMatchObject({ ok: false, errors: { imageKey: expect.any(String) } });
    expect(draft({ title: "An idea", imageKey: "3f2a1b4c-0000-4000-8000-000000000001.pdf" })).toMatchObject({ ok: false });
  });

  test("always needs a title, of at most 60 characters", () => {
    expect(draft({})).toMatchObject({ ok: false, errors: { title: expect.any(String) } });
    expect(draft({ title: "x".repeat(61) })).toMatchObject({ ok: false, errors: { title: expect.stringContaining("60") } });
    expect(draft({ title: "x".repeat(60) }).ok).toBe(true);
  });

  test("needs a session type, a time and a recording answer to publish", () => {
    const result = checkSessionForm({ ...emptyForm(), title: "An idea" }, { publish: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(["date", "lengthMinutes", "recorded", "sessionTypes", "start"]);
  });

  test("saves a draft with the form's default length but no date or start", () => {
    const result = draft({ title: "An idea", lengthMinutes: "60" });
    expect(result.ok && result.values.startsAt).toBeNull();
  });

  test("asks for the date, start and length together, even in a draft", () => {
    const result = draft({ title: "An idea", date: "2027-03-17" });
    expect(result).toMatchObject({ ok: false, errors: { start: expect.any(String), lengthMinutes: expect.any(String) } });
  });

  test("keeps sessions between 15 minutes and 12 hours", () => {
    expect(checkSessionForm({ ...complete, lengthMinutes: "10" }, { publish: true }).ok).toBe(false);
    expect(checkSessionForm({ ...complete, lengthMinutes: "721" }, { publish: true }).ok).toBe(false);
    expect(checkSessionForm({ ...complete, lengthMinutes: "15" }, { publish: true }).ok).toBe(true);
  });

  test("lets a session run past midnight", () => {
    const result = checkSessionForm({ ...complete, start: "23:30", lengthMinutes: "60" }, { publish: true });
    expect(result.ok && result.values.endsAt?.toISOString()).toBe("2027-03-18T04:30:00.000Z");
  });

  test("rejects a start time the clock change skips", () => {
    const result = checkSessionForm({ ...complete, date: "2027-03-14", start: "02:30" }, { publish: true });
    expect(result).toMatchObject({ ok: false, errors: { start: expect.stringContaining("clocks change") } });
  });

  test("keeps the date within the event, when its dates are set", () => {
    const window = { first: "2027-03-08", last: "2027-04-04" };
    expect(checkSessionForm({ ...complete, date: "2027-03-07" }, { publish: true, eventWindow: window }).ok).toBe(false);
    expect(checkSessionForm(complete, { publish: true, eventWindow: window }).ok).toBe(true);
  });

  test("rejects a meeting link that isn't a web address, and warns about http", () => {
    expect(checkSessionForm({ ...complete, meetingLink: "zoom meeting 123" }, { publish: true }).ok).toBe(false);
    const insecure = checkSessionForm({ ...complete, meetingLink: "http://example.org/room" }, { publish: true });
    expect(insecure.ok && insecure.warnings).toHaveLength(1);
  });

  test("uses a city and venue instead of a meeting link for in-person sessions", () => {
    const result = checkSessionForm(
      { ...complete, sessionTypes: ["in_person", "connecting"], city: "Toronto", venueNote: "Room 2", meetingLink: "not used" },
      { publish: true },
    );
    expect(result.ok && result.values).toMatchObject({ meetingLink: null, city: "Toronto", venueNote: "Room 2" });
  });

  test("stores no recording as private, and needs an audience for a recording", () => {
    const notRecorded = checkSessionForm({ ...complete, recorded: "no" }, { publish: true });
    expect(notRecorded.ok && notRecorded.values.privacy).toBe("private");
    expect(checkSessionForm({ ...complete, recordingAudience: "" }, { publish: true }).ok).toBe(false);
  });

  test("keeps AI permissions only when the assistant may attend", () => {
    const declined = checkSessionForm({ ...complete, aiAllowed: "no", aiPermissions: ["recording"] }, { publish: true });
    expect(declined.ok && declined.values.aiPermissions).toEqual([]);
    expect(checkSessionForm({ ...complete, aiAllowed: "yes" }, { publish: true }).ok).toBe(false);
  });

  test("rejects options that aren't on the form", () => {
    expect(checkSessionForm({ ...complete, sessionTypes: ["karaoke"] }, { publish: true }).ok).toBe(false);
  });

  test("needs a session type besides In-Person to publish on Limicon's schedule, but not on Liminal's", () => {
    expect(checkSessionForm({ ...complete, sessionTypes: ["in_person"], city: "Toronto" }, { publish: true }).ok).toBe(false);
    expect(checkSessionForm({ ...complete, sessionTypes: ["in_person", "fun"], city: "Toronto" }, { publish: true }).ok).toBe(true);
    expect(checkSessionForm({ ...complete, sessionTypes: ["in_person"], city: "Toronto", recorded: "no" }, { publish: true, liminal: true }).ok).toBe(true);
    expect(checkSessionForm({ ...complete, timeZone: "Nowhere/Else" }, { publish: true }).ok).toBe(false);
  });

  test("won't publish a session dated in the past, but saves it as a draft", () => {
    // `complete` starts at noon in Toronto on 2027-03-17, which is 16:00 UTC.
    const errorsAt = (now: string, publish = true) => {
      const result = checkSessionForm(complete, { publish, now: new Date(now) });
      return result.ok ? null : result.errors;
    };
    expect(errorsAt("2027-03-17T15:59:00Z")).toBeNull();
    expect(errorsAt("2027-03-18T12:00:00Z")).toMatchObject({ date: "The date needs to be in the future." });
    expect(errorsAt("2027-03-17T16:00:00Z")).toMatchObject({ start: "The start time needs to be in the future." });
    expect(errorsAt("2027-03-18T12:00:00Z", false)).toBeNull();
    expect(checkSessionForm(complete, { publish: true }).ok).toBe(true);
  });

  test("a session on the calendar keeps its past date when edited, but can't move to another past date", () => {
    const now = new Date("2027-03-20T12:00:00Z");
    const savedStart = new Date("2027-03-17T16:00:00Z");
    expect(checkSessionForm(complete, { publish: true, now, savedStart }).ok).toBe(true);
    expect(checkSessionForm({ ...complete, date: "2027-03-16" }, { publish: true, now, savedStart }).ok).toBe(false);
    expect(checkSessionForm({ ...complete, date: "2027-03-21" }, { publish: true, now, savedStart }).ok).toBe(true);
  });

  test("a session has ended once it's on the calendar and its end has passed", () => {
    const now = new Date("2027-03-17T17:00:00Z").getTime();
    expect(sessionHasEnded({ published: true, endsAt: new Date("2027-03-17T17:00:00Z") }, now)).toBe(true);
    expect(sessionHasEnded({ published: true, endsAt: "2027-03-17T17:01:00Z" }, now)).toBe(false);
    expect(sessionHasEnded({ published: false, endsAt: new Date("2027-03-01T00:00:00Z") }, now)).toBe(false);
    expect(sessionHasEnded({ published: true, endsAt: null }, now)).toBe(false);
  });
});

describe("readSessionForm and sessionToFormInput", () => {
  test("a saved session fills the form back in, in the host's time zone", () => {
    const form = new FormData();
    for (const [key, value] of Object.entries(complete)) {
      if (Array.isArray(value)) value.forEach((v) => form.append(key, typeof v === "string" ? v : JSON.stringify(v)));
      else if (typeof value === "boolean") { if (value) form.append(key, "on"); }
      else form.append(key, value);
    }
    const input = readSessionForm(form);
    expect(input).toEqual(complete);

    const result = checkSessionForm(input, { publish: true });
    if (!result.ok) throw new Error("expected a valid form");
    const description = JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "We talk about the in-between." }] }] });
    expect(sessionToFormInput(result.values)).toEqual({ ...complete, description, meetingLink: "https://zoom.us/j/123" });
  });
});

describe("repeating sessions", () => {
  const window = { first: "2027-03-07", last: "2027-04-03" };
  const check = (input: Partial<SessionFormInput>) =>
    checkSessionForm({ ...complete, yearRound: false, date: "2027-03-10", start: "12:00", lengthMinutes: "60", ...input }, { publish: true, eventWindow: window, today: "2027-03-01" });
  const starts = (result: ReturnType<typeof check>) => {
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.values.repeats.map((r) => r.startsAt.toISOString());
  };

  test("weekly keeps the clock time across a daylight-saving change, up to the event's last day", () => {
    // Toronto moves to daylight time on 14 March: noon is 17:00 UTC before and 16:00 after.
    expect(starts(check({ repeat: "weekly" }))).toEqual([
      "2027-03-17T16:00:00.000Z",
      "2027-03-24T16:00:00.000Z",
      "2027-03-31T16:00:00.000Z",
    ]);
  });

  test("every two weeks stops at the date the host chose, and each repeat keeps the length", () => {
    const result = check({ repeat: "biweekly", repeatUntil: "2027-03-24" });
    expect(starts(result)).toEqual(["2027-03-24T16:00:00.000Z"]);
    if (result.ok) expect(result.values.repeats[0]!.endsAt.toISOString()).toBe("2027-03-24T17:00:00.000Z");
  });

  test("custom dates each have their own start time, skipping blank rows and the first date", () => {
    expect(starts(check({ repeat: "custom", extraDates: ["2027-03-20", "", "2027-03-10"], extraStarts: ["09:30", "", "12:00"] }))).toEqual([
      "2027-03-20T13:30:00.000Z",
    ]);
  });

  test("explains what's missing or out of range", () => {
    expect(check({ repeat: "custom", extraDates: [""], extraStarts: [""] })).toMatchObject({ ok: false, errors: { extraDates: expect.any(String) } });
    expect(check({ repeat: "custom", extraDates: ["2027-03-20"], extraStarts: [""] })).toMatchObject({ ok: false, errors: { extraDates: expect.stringContaining("start time") } });
    expect(check({ repeat: "custom", extraDates: ["2027-05-01"], extraStarts: ["12:00"] })).toMatchObject({ ok: false, errors: { extraDates: expect.stringContaining("within the event") } });
    expect(check({ repeat: "weekly", repeatUntil: "2027-03-12" })).toMatchObject({ ok: false, errors: { repeatUntil: expect.stringContaining("a week") } });
    expect(check({ repeat: "weekly", repeatUntil: "2027-05-01" })).toMatchObject({ ok: false, errors: { repeatUntil: expect.any(String) } });
    expect(check({ repeat: "monthly" })).toMatchObject({ ok: false, errors: { repeat: expect.any(String) } });
    expect(draft({ title: "An idea", repeat: "weekly" })).toMatchObject({ ok: false, errors: { repeat: expect.any(String) } });
  });

  test("a year-round session may repeat past the event's last day, and those dates leave the event", () => {
    const result = check({ yearRound: true, repeat: "biweekly", repeatUntil: "2027-04-21" });
    expect(starts(result)).toEqual(["2027-03-24T16:00:00.000Z", "2027-04-07T16:00:00.000Z", "2027-04-21T16:00:00.000Z"]);
    if (!result.ok) return;
    expect(result.values.repeats.map((r) => r.afterEvent)).toEqual([false, true, true]);
    expect(result.values.afterEvent).toBe(false);
    expect(result.values.openSeries).toBeNull();
  });

  test("no end date makes 12 weeks of dates, and needs the year-round box", () => {
    const result = check({ yearRound: true, repeat: "weekly", repeatNoEnd: true, sameDetails: false, repeatTitles: ["Part 2"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 12 weeks past the first date, 10 March, since it's after today.
    expect(result.values.repeats).toHaveLength(12);
    expect(result.values.repeats.at(-1)!.startsAt.toISOString()).toBe("2027-06-02T16:00:00.000Z");
    expect(result.values.openSeries).toBe("weekly");
    // A series with no end date shares one title, since later dates copy the latest.
    expect(result.values.repeats.every((r) => r.title === undefined)).toBe(true);
    expect(check({ repeat: "weekly", repeatNoEnd: true })).toMatchObject({ ok: false, errors: { repeatUntil: expect.stringContaining("continue beyond Limicon") } });
  });

  test("a year-round date may itself fall after the event", () => {
    const result = check({ yearRound: true, date: "2027-05-05" });
    expect(result).toMatchObject({ ok: true, values: { afterEvent: true } });
    expect(check({ date: "2027-05-05" })).toMatchObject({ ok: false, errors: { date: expect.any(String) } });
  });

  test("a series' next date keeps the clock time, or moves an hour where the clocks skip it", () => {
    const zone = "America/Toronto";
    // 10 March 12:00 EST, then 17 March 12:00 EDT.
    const noon = nextSeriesDate({ startsAt: new Date("2027-03-10T17:00:00Z"), endsAt: new Date("2027-03-10T18:00:00Z"), timeZone: zone }, "weekly");
    expect(noon).toEqual({ startsAt: new Date("2027-03-17T16:00:00Z"), endsAt: new Date("2027-03-17T17:00:00Z") });
    // 2:30 on 14 March doesn't exist in Toronto, so it's 3:30 EDT.
    const early = nextSeriesDate({ startsAt: new Date("2027-02-28T07:30:00Z"), endsAt: new Date("2027-02-28T08:00:00Z"), timeZone: zone }, "biweekly");
    expect(early.startsAt.toISOString()).toBe("2027-03-14T07:30:00.000Z");
  });

  test("a session that doesn't repeat has no repeats", () => {
    expect(starts(check({}))).toEqual([]);
  });

  test("lists the dates the form shows a title and description box for, in order", () => {
    const base = { date: "2027-03-10", start: "12:00", repeatUntil: "", repeatNoEnd: false, extraDates: [], extraStarts: [] };
    expect(repeatRows({ ...base, repeat: "weekly" }, "2027-03-31")).toEqual([
      { date: "2027-03-17", start: "12:00" },
      { date: "2027-03-24", start: "12:00" },
      { date: "2027-03-31", start: "12:00" },
    ]);
    expect(repeatRows({ ...base, repeat: "biweekly", repeatUntil: "2027-03-24" }, null)).toEqual([{ date: "2027-03-24", start: "12:00" }]);
    expect(repeatRows({ ...base, repeat: "custom", extraDates: ["2027-03-20", ""], extraStarts: ["09:30", ""] }, null)).toEqual([
      { date: "2027-03-20", start: "09:30" },
    ]);
    expect(repeatRows({ ...base, date: "", repeat: "weekly" }, "2027-03-31")).toEqual([]);
  });

  test("gives each date its own title and description when the host asks, and the first's otherwise", () => {
    const parts = { repeat: "weekly", repeatTitles: ["Part 2: Roots", "", "Part 4: Seeds"], repeatDescriptions: ["", "Bring a notebook", ""] };
    const own = check({ ...parts, sameDetails: false });
    if (!own.ok) throw new Error(JSON.stringify(own.errors));
    expect(own.values.repeats.map((r) => r.title)).toEqual(["Part 2: Roots", undefined, "Part 4: Seeds"]);
    expect(own.values.repeats.map((r) => r.description)).toEqual([undefined, "Bring a notebook", undefined]);
    expect(own.values.repeats[1]!.descriptionDoc).toMatchObject({ type: "doc" });

    const same = check({ ...parts, sameDetails: true });
    if (!same.ok) throw new Error(JSON.stringify(same.errors));
    expect(same.values.repeats.every((r) => r.title === undefined && r.descriptionDoc === undefined)).toBe(true);

    expect(check({ repeat: "weekly", sameDetails: false, repeatTitles: ["x".repeat(61)] })).toMatchObject({
      ok: false,
      errors: { repeatTitles: expect.stringContaining("session 2") },
    });
  });

  test("reads the per-date boxes and the same-details checkbox from the form", () => {
    const form = new FormData();
    form.append("repeatTitles", " Part 2 ");
    form.append("repeatDescriptions", "");
    expect(readSessionForm(form)).toMatchObject({ sameDetails: false, repeatTitles: ["Part 2"], repeatDescriptions: [""] });
    form.append("sameDetails", "on");
    expect(readSessionForm(form).sameDetails).toBe(true);
  });
});

describe("co-hosts", () => {
  const ada = { id: "6f1c1e3a-1b2c-4d5e-8f90-123456789abc", name: "Ada Lovelace" };

  test("are read from the tags' hidden fields, ignoring anything else", () => {
    const form = new FormData();
    form.append("coHosts", JSON.stringify(ada));
    form.append("coHosts", "Grace Hopper");
    expect(readSessionForm(form).coHosts).toEqual([ada]);
  });

  test("are saved as ids, once each, and must be real ids", () => {
    const result = draft({ title: "An idea", coHosts: [ada, ada] });
    if (!result.ok) throw new Error("expected a valid form");
    expect(result.values.coHostIds).toEqual([ada.id]);
    expect(draft({ title: "An idea", coHosts: [{ id: "grace", name: "Grace" }] })).toMatchObject({ ok: false, errors: { coHosts: expect.any(String) } });
  });
});

describe("the formatted description", () => {
  const bulleted = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Bring", marks: [{ type: "bold" }] }, { type: "text", text: " a notebook." }] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Pens" }] }] }] },
      { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
    ],
  };

  test("keeps the editor's formatting, drops unsafe links, and saves plain text for search", () => {
    const result = draft({ title: "An idea", description: JSON.stringify(bulleted) });
    if (!result.ok) throw new Error("expected a valid form");
    expect(result.values.description).toBe("Bring a notebook.\n• Pens\nx");
    expect(result.values.descriptionDoc?.content[0]).toEqual(bulleted.content[0]);
    expect(JSON.stringify(result.values.descriptionDoc)).not.toContain("javascript");
  });

  test("reads plain text as a paragraph a line, and an empty editor as no description", () => {
    const plain = draft({ title: "An idea", description: "One\nTwo" });
    if (!plain.ok) throw new Error("expected a valid form");
    expect(plain.values.descriptionDoc?.content).toHaveLength(2);
    const empty = draft({ title: "An idea", description: JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }) });
    if (!empty.ok) throw new Error("expected a valid form");
    expect(empty.values).toMatchObject({ description: null, descriptionDoc: null });
  });

  test("limits its length", () => {
    expect(draft({ title: "An idea", description: "x".repeat(10_001) })).toMatchObject({ ok: false, errors: { description: expect.any(String) } });
  });
});

test("says bots may record when the host isn't recording but allows them to", () => {
  expect(notRecordedByHost(false)).toBe("Being recorded: No");
  expect(notRecordedByHost(true)).toBe("Being recorded: Not by the host, but bots are allowed to record");
});
