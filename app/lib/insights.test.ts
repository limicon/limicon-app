import { describe, expect, test } from "vitest";

import {
  buildFunnel, changeFrom, countOf, dropOffSentence, filterQuery, funnelFromTotals, funnelRows, funnelTotals, largestDropOff, mostWanted, percent, perSession, readFilters, roughTime, shownGroup, startToFinish, weeksUpTo,
  type DemandRow, type FunnelPerson, type FunnelStep,
} from "./insights";

const NOW = new Date("2027-03-20T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const step = (key: string, extra: Partial<FunnelStep> = {}): FunnelStep => ({ key, label: key.toUpperCase(), counts: "", days: 7, ...extra });
const STEPS = [step("a"), step("b"), step("c")];
const many = (n: number, person: FunnelPerson) => Array.from({ length: n }, () => person);
const run = (people: FunnelPerson[], steps = STEPS, recorded = true) => buildFunnel(steps, people, { now: NOW, recorded });

describe("a page's dates", () => {
  const read = (query: string, now = NOW) => readFilters(new URLSearchParams(query), now);

  test("are the whole edition, without the team, unless the address says otherwise", () => {
    expect(read("")).toEqual({ range: "edition", first: null, last: null, from: null, to: null, team: false });
    for (const bad of ["range=year", "range=custom", "range=custom&from=2027-02-30", "range=custom&from=2027-03-05&to=2027-03-01"]) expect(read(bad).range, bad).toBe("edition");
    expect(read("team=1").team).toBe(true);
  });

  test("count today in Toronto as the last of the days", () => {
    // Already the 20th in UTC, still the 19th in Toronto.
    expect(read("range=7", new Date("2027-03-20T02:00:00Z"))).toMatchObject({ first: "2027-03-13", last: "2027-03-19" });
  });

  test("start and end at Toronto's midnight on both sides of each clock change", () => {
    const day = (d: string) => { const { from, to } = read(`range=custom&from=${d}&to=${d}`); return [from!.toISOString(), (Number(to) - Number(from)) / 3_600_000]; };
    expect(day("2027-03-13")).toEqual(["2027-03-13T05:00:00.000Z", 24]);
    expect(day("2027-03-14")).toEqual(["2027-03-14T05:00:00.000Z", 23]);
    expect(day("2027-11-07")).toEqual(["2027-11-07T04:00:00.000Z", 25]);
  });

  test("can be open at one end, and survive being made an address again", () => {
    expect(read("range=custom&from=2027-03-01")).toMatchObject({ range: "custom", to: null });
    for (const query of ["", "range=30", "range=custom&from=2027-03-01&to=2027-03-05&team=1"]) expect(filterQuery(read(query)).toString()).toBe(query);
  });
});

describe("small groups", () => {
  test("a rate on fewer than 10 people shows only its counts", () => {
    expect([percent(3, 9), percent(3, 10), percent(0, 0)]).toEqual([null, 30, null]);
    expect([countOf(3, 9), countOf(14, 22)]).toEqual(["3 of 9", "14 of 22 (64%)"]);
  });
  test("a breakdown hides groups of 1 to 4", () => {
    expect([0, 1, 4, 5].map(shownGroup)).toEqual([0, null, null, 5]);
  });
});

describe("a funnel", () => {
  test("continued, stopped, in progress and unknown add up to the step above", () => {
    const funnel = run([
      { at: [ago(30), ago(20), ago(19)] },
      { at: [ago(30), ago(20), null] },
      { at: [ago(30), ago(2), null] },
      { at: [ago(30), ago(20), null], unknownLast: true },
      { at: [ago(30), null, null] },
      { at: [ago(1), null, null] },
      { at: [null, null, null] },
    ]);
    expect(funnel.steps.map((s) => s.reached)).toEqual([6, 4, 1]);
    expect(funnel.gaps).toEqual([
      { reached: 6, continued: 4, stopped: 1, inProgress: 1, unknown: 0 },
      { reached: 4, continued: 1, stopped: 1, inProgress: 1, unknown: 1 },
    ]);
    for (const gap of funnel.gaps) expect(gap!.continued + gap!.stopped + gap!.inProgress + gap!.unknown).toBe(gap!.reached);
  });

  test("someone has stopped once their days are up, or a date of their own has passed", () => {
    const gap = (person: FunnelPerson) => run([person]).gaps[0]!;
    expect(gap({ at: [ago(6.9), null, null] }).inProgress).toBe(1);
    expect(gap({ at: [ago(7), null, null] }).stopped).toBe(1);
    expect(gap({ at: [ago(60), null, null], until: [ago(-1)] }).inProgress).toBe(1);
    expect(gap({ at: [ago(1), null, null], until: [ago(0.5)] }).stopped).toBe(1);
  });

  test("someone who got further without a step is left out, not counted as stopping", () => {
    const funnel = run([{ at: [ago(30), null, ago(20)] }, { at: [null, ago(30), ago(20)] }]);
    expect(funnel).toMatchObject({ skipped: 2, steps: [{ reached: 0 }, { reached: 0 }, { reached: 0 }] });
  });

  test("a step that isn't recorded has no figure, nor do the gaps beside it", () => {
    const steps = [step("a"), step("b", { event: true }), step("c"), step("d")];
    const funnel = run([{ at: [ago(30), null, ago(20), null] }], steps, false);
    expect(funnel.steps.map((s) => s.reached)).toEqual([1, null, 1, 0]);
    expect(funnel.gaps).toEqual([null, null, { reached: 1, continued: 0, stopped: 1, inProgress: 0, unknown: 0 }]);
    expect(funnel.skipped).toBe(0);
    expect(startToFinish(funnel)).toEqual({ started: 1, finished: 0 });
  });

  test("names the largest share that stopped among gaps with 10 people, the earlier on a tie", () => {
    const stoppedAt = (n: number) => ({ at: [0, 1, 2].map((i) => (i < n ? ago(30) : null)) });
    // 4 of 20 stop first, then 8 of 16.
    const funnel = run([...many(4, stoppedAt(1)), ...many(8, stoppedAt(2)), ...many(8, stoppedAt(3))]);
    expect(largestDropOff(funnel)).toBe(1);
    expect(dropOffSentence(funnel)).toBe("Largest drop-off: after “B”. 8 of 16 people (50%) stopped here.");
    // Half stop at each, but only the first has enough people.
    expect(largestDropOff(run([...many(6, stoppedAt(1)), ...many(5, stoppedAt(2)), ...many(1, stoppedAt(3))]))).toBe(0);
    expect(largestDropOff(run([...many(20, stoppedAt(1)), ...many(10, stoppedAt(2)), ...many(10, stoppedAt(3))]))).toBe(0);
  });

  test("says when there's too little to go on, or nobody stopped", () => {
    expect(dropOffSentence(run(many(9, { at: [ago(30), null, null] })))).toMatch(/isn't enough data yet/);
    expect(dropOffSentence(run(many(10, { at: [ago(30), ago(30), ago(30)] })))).toBe("Nobody has stopped partway so far.");
  });

  test("comes back the same from its stored totals, unrecorded steps included", () => {
    const people = [{ at: [ago(30), ago(20), null] }, { at: [ago(1), null, null] }, { at: [ago(30), ago(9), null], unknownLast: true }, { at: [null, null, ago(1)] }];
    for (const recorded of [true, false]) {
      const steps = [step("a"), step("b"), step("c", { event: true })];
      const funnel = run(people, steps, recorded);
      expect(funnelFromTotals(steps, new Map(funnelTotals(funnel).map((t) => [t.dimension, t.people])))).toEqual(funnel);
    }
  });

  test("downloads a row a step, without a rate for few people", () => {
    const funnel = run(many(10, { at: [ago(30), null, null] }));
    expect(funnelRows(funnel).rows).toEqual([["A", 10, 0, 10, 100, 0, 0], ["B", 0, 0, 0, "", 0, 0], ["C", 0, "", "", "", "", ""]]);
  });
});

describe("weeks", () => {
  test("start on Monday and end with the day's own week", () => {
    expect(weeksUpTo("2027-03-10", 3)).toEqual(["2027-02-22", "2027-03-01", "2027-03-08"]);
    expect(weeksUpTo("2027-03-08", 1)).toEqual(["2027-03-08"]);
    expect(weeksUpTo("2027-03-14", 1)).toEqual(["2027-03-08"]);
    expect(weeksUpTo("2027-01-01", 1)).toEqual(["2026-12-28"]);
  });

  test("say roughly how long something took", () => {
    expect([0.2, 1, 5.4, 47, 48, 80].map(roughTime)).toEqual(["an hour", "1 hour", "5 hours", "47 hours", "2 days", "3 days"]);
  });

  test("say how they differ from the ones before", () => {
    expect(changeFrom(5, 2)).toBe("3 more than the 7 days before");
    expect(changeFrom(2, 5)).toBe("3 fewer than the 7 days before");
    expect(changeFrom(0, 0)).toBe("the same as the 7 days before");
  });
});

describe("what's most wanted", () => {
  const row = (label: string, sessions: number, rsvps: number): DemandRow => ({ label, sessions, rsvps, came: 0, expected: 0 });
  test("goes by RSVPs per session, not by how many there are", () => {
    expect(mostWanted([row("many", 10, 50), row("loved", 3, 30), row("one hit", 1, 90)])?.label).toBe("loved");
    expect(perSession(row("a", 3, 10))).toBe(3.3);
    expect(perSession(row("none", 0, 0))).toBeNull();
  });
  test("isn't said when too little is offered to compare, or it's a tie", () => {
    expect(mostWanted([row("a", 5, 50), row("b", 2, 1)])).toBeNull();
    expect(mostWanted([row("a", 5, 50), row("b", 3, 30)])).toBeNull();
  });
});
