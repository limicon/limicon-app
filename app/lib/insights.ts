/**
 * The rules behind the console's Insights pages (docs/feature-analytics.md → How drop-off is
 * measured): the dates a page covers, when a group is too small for a figure, and the arithmetic of
 * a funnel. Pure functions, so the pages, the downloads and the daily totals all count alike.
 */
import { addDays, parseDate } from "~/lib/calendar";
import { instantToZoned, zonedToInstant } from "~/lib/zoned-time";

/** Where the team works, whose days the pages and the daily totals count in. */
export const TEAM_ZONE = "America/Toronto";

/** A rate on fewer people than this shows only its counts. */
export const RATE_MIN = 10;
/** A breakdown doesn't show groups with fewer people than this. */
export const GROUP_MIN = 5;
/** How long after an edition's last day its events are kept. */
export const KEEP_DAYS = 90;

const DAY = 86_400_000;

// --- What a page covers ------------------------------------------------------------------------

export const RANGES = [
  { value: "edition", label: "This edition" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "custom", label: "Dates I choose" },
] as const;
export type Range = (typeof RANGES)[number]["value"];

/** `first` and `last` are Toronto days, both included. `from` and `to` are the same as instants, `to` just after the end. Null means no limit. */
export type InsightFilters = {
  range: Range;
  first: string | null;
  last: string | null;
  from: Date | null;
  to: Date | null;
  /** Whether people holding any admin role are counted. */
  team: boolean;
};

const midnight = (day: string) => zonedToInstant(day, "00:00", TEAM_ZONE) as Date;

/** What an address asks for. Dates that can't be read, or that end before they start, fall back to the whole edition. */
export function readFilters(query: URLSearchParams, now = new Date()): InsightFilters {
  const team = query.get("team") === "1";
  const wanted = query.get("range");
  const between = (range: Range, first: string | null, last: string | null): InsightFilters => ({
    range, first, last, team, from: first && midnight(first), to: last && midnight(addDays(last, 1)),
  }) as InsightFilters;
  const today = instantToZoned(now, TEAM_ZONE).date;
  if (wanted === "7" || wanted === "30") return between(wanted, addDays(today, 1 - Number(wanted)), today);
  if (wanted === "custom") {
    const [first, last] = [parseDate(query.get("from")), parseDate(query.get("to"))];
    if ((first || last) && !(first && last && last < first)) return between("custom", first, last);
  }
  return between("edition", null, null);
}

/** The filters as an address, for tabs and downloads. */
export function filterQuery(filters: InsightFilters): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.range !== "edition") query.set("range", filters.range);
  if (filters.range === "custom") {
    if (filters.first) query.set("from", filters.first);
    if (filters.last) query.set("to", filters.last);
  }
  if (filters.team) query.set("team", "1");
  return query;
}

// --- Weeks -------------------------------------------------------------------------------------

/** A week, by its Monday, and how many. Null when nothing was recorded then. */
export type WeekCount = { weekOf: string; count: number | null };

/** The Mondays of the `count` weeks ending with the one `day` is in, oldest first. */
export function weeksUpTo(day: string, count: number): string[] {
  const sinceMonday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: count }, (_, i) => addDays(day, -sinceMonday - 7 * (count - 1 - i)));
}

/** How far back the weekly charts go. */
export const CHART_WEEKS = 12;

/** The day a page's charts end with: today, or the edition's last day once only its totals are left. */
export const lastChartDay = (over: boolean, endsOn: string | null, now: Date) => (over && endsOn) || instantToZoned(now, TEAM_ZONE).date;

/**
 * The first week a recorded figure covers. Weeks before it have no figure, rather than nobody in them.
 * `kept` is the weeks left once events are deleted, when they're all there is to go by.
 */
export function firstRecordedWeek({ since, over }: { since: Date | null; over: boolean }, kept: { week: string }[]): string {
  const never = "9999";
  if (over) return kept.map((row) => row.week).sort()[0] ?? never;
  return since ? weeksUpTo(instantToZoned(since, TEAM_ZONE).date, 1)[0]! : never;
}

/** Counts by week as a chart needs them, a week without a row being none, or not recorded before `first`. */
export const fillWeeks = (weeks: string[], rows: { week: string; count: number }[], first: string | null = null): WeekCount[] =>
  weeks.map((week) => ({ weekOf: week, count: first !== null && week < first ? null : rows.find((row) => row.week === week)?.count ?? 0 }));

/** A length of time in words, such as "5 hours" or "3 days". */
export function roughTime(hours: number): string {
  if (hours < 1) return "an hour";
  const [amount, unit] = hours < 48 ? [Math.round(hours), "hour"] : [Math.round(hours / 24), "day"];
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}

/** "3 more than the 7 days before". */
export function changeFrom(now: number, before: number): string {
  if (now === before) return "the same as the 7 days before";
  return `${Math.abs(now - before)} ${now > before ? "more" : "fewer"} than the 7 days before`;
}

// --- Small groups ------------------------------------------------------------------------------

/** A share as a whole percent, or null when too few people are behind it. */
export const percent = (part: number, whole: number): number | null => (whole < RATE_MIN ? null : Math.round((part / whole) * 100));

/** "14 of 22 (64%)", or without the rate when it's of too few people. */
export function countOf(part: number, whole: number): string {
  return `${part} of ${whole}${shareOf(part, whole)}`;
}

/** " (64%)" to follow a count, or nothing when it's of too few people. */
export function shareOf(part: number, whole: number): string {
  const rate = percent(part, whole);
  return rate === null ? "" : ` (${rate}%)`;
}

/** A group in a breakdown: its people, or null when there are too few to show. Nobody at all is safe to say. */
export const shownGroup = (people: number): number | null => (people > 0 && people < GROUP_MIN ? null : people);

// --- Funnels -----------------------------------------------------------------------------------

export type FunnelStep = {
  key: string;
  label: string;
  /** Needs recorded events, so it's grayed out for an edition that has none. */
  event?: true;
  /** "What this counts", shown on the page. */
  counts: string;
  /** Days someone has after this step before they count as having stopped, unless they carry a deadline of their own. */
  days: number;
};

/** Someone's way through a funnel: when they reached each step, or null. No name or id. */
export type FunnelPerson = {
  at: (Date | null)[];
  /** For a gap whose wait ends on a date of its own, such as a session's start: that date, by the step before it. */
  until?: (Date | null)[];
  /** The last step can't be known for them: they don't let their visits be counted, or came before counting began. */
  unknownLast?: boolean;
};

export type FunnelGap = { reached: number; continued: number; stopped: number; inProgress: number; unknown: number };
export type Funnel = {
  /** People at each step, or null for a step that isn't recorded. */
  steps: { key: string; label: string; counts: string; reached: number | null }[];
  /** What happened after each step but the last. Null beside a step that isn't recorded. */
  gaps: (FunnelGap | null)[];
  /** People left out because they got further without an earlier step. */
  skipped: number;
};

/**
 * Counts people through a funnel. Someone counts at a step once they've reached it and every step
 * before it. Someone who got further without one of the steps hasn't dropped off, so they're left out
 * and counted apart. In every gap, continued, stopped, in progress and unknown add up to the people
 * who reached the step above it.
 */
export function buildFunnel(steps: readonly FunnelStep[], people: readonly FunnelPerson[], { now, recorded }: { now: Date; recorded: boolean }): Funnel {
  const known = steps.map((step) => recorded || !step.event);
  const active = steps.map((_, i) => i).filter((i) => known[i]);
  const reached = steps.map((_, i) => (known[i] ? 0 : null));
  const gaps = steps.slice(0, -1).map((_, i): FunnelGap | null => (known[i] && known[i + 1] ? { reached: 0, continued: 0, stopped: 0, inProgress: 0, unknown: 0 } : null));
  let skipped = 0;
  for (const person of people) {
    const missing = active.findIndex((i) => !person.at[i]);
    const got = missing === -1 ? active.length : missing;
    if (active.slice(got).some((i) => person.at[i])) {
      skipped++;
      continue;
    }
    for (const i of active.slice(0, got)) {
      reached[i]!++;
      const gap = gaps[i];
      if (!gap) continue;
      gap.reached++;
      if (person.at[i + 1]) gap.continued++;
      else if (person.unknownLast && i + 1 === steps.length - 1) gap.unknown++;
      else if ((person.until?.[i] ?? new Date(person.at[i]!.getTime() + steps[i]!.days * DAY)) > now) gap.inProgress++;
      else gap.stopped++;
    }
  }
  return { steps: steps.map(({ key, label, counts }, i) => ({ key, label, counts, reached: reached[i]! })), gaps, skipped };
}

/** The gap where the largest share stopped, among those enough people reached, or null when none qualifies. The earlier wins a tie. */
export function largestDropOff(funnel: Funnel): number | null {
  let worst: number | null = null;
  const share = (i: number) => funnel.gaps[i]!.stopped / funnel.gaps[i]!.reached;
  funnel.gaps.forEach((gap, i) => {
    if (gap && gap.reached >= RATE_MIN && (worst === null || share(i) > share(worst))) worst = i;
  });
  return worst;
}

/** The sentence at the top of a funnel: where most people stop. */
export function dropOffSentence(funnel: Funnel): string {
  const worst = largestDropOff(funnel);
  if (worst === null) return `There isn't enough data yet to say where people stop: no step has ${RATE_MIN} people in it.`;
  const { stopped, reached } = funnel.gaps[worst]!;
  if (stopped === 0) return "Nobody has stopped partway so far.";
  return `Largest drop-off: after “${funnel.steps[worst]!.label}”. ${stopped} of ${reached} people (${percent(stopped, reached)}%) stopped here.`;
}

/** The first and last recorded steps' people, for "Started to finished". */
export function startToFinish(funnel: Funnel): { started: number; finished: number } | null {
  const counts = funnel.steps.map((step) => step.reached).filter((n) => n !== null);
  return counts.length < 2 ? null : { started: counts[0]!, finished: counts.at(-1)! };
}

// --- Funnels as stored totals ------------------------------------------------------------------

const PARTS = { stopped: "stopped", inProgress: "in_progress", unknown: "unknown" } as const;

/** A funnel as `analytics_totals` keeps it, such as `ticket:stopped`. A step that isn't recorded has no rows. */
export function funnelTotals(funnel: Funnel): { dimension: string; people: number }[] {
  return [
    { dimension: "skipped", people: funnel.skipped },
    ...funnel.steps.flatMap((step, i) => {
      if (step.reached === null) return [];
      const gap = funnel.gaps[i];
      return [
        { dimension: `${step.key}:reached`, people: step.reached },
        ...(gap ? Object.entries(PARTS).map(([part, name]) => ({ dimension: `${step.key}:${name}`, people: gap[part as keyof typeof PARTS] })) : []),
      ];
    }),
  ];
}

/** The funnel back from its stored totals. */
export function funnelFromTotals(steps: readonly FunnelStep[], people: ReadonlyMap<string, number>): Funnel {
  const reached = steps.map((step) => people.get(`${step.key}:reached`) ?? null);
  return {
    steps: steps.map(({ key, label, counts }, i) => ({ key, label, counts, reached: reached[i]! })),
    gaps: steps.slice(0, -1).map((step, i) => {
      if (reached[i] == null || reached[i + 1] == null) return null;
      const part = (name: string) => people.get(`${step.key}:${name}`) ?? 0;
      const [stopped, inProgress, unknown] = [part("stopped"), part("in_progress"), part("unknown")];
      return { reached: reached[i], continued: reached[i] - stopped - inProgress - unknown, stopped, inProgress, unknown };
    }),
    skipped: people.get("skipped") ?? 0,
  };
}

/** The funnel as a table, for its download: a row a step, with what happened after it. */
export function funnelRows(funnel: Funnel): { header: string[]; rows: unknown[][] } {
  return {
    header: ["Step", "Reached", "Continued", "Stopped", "Stopped (%)", "In progress", "Can't tell"],
    rows: funnel.steps.map((step, i) => {
      const gap = funnel.gaps[i];
      if (step.reached === null) return [step.label, "Not recorded yet", "", "", "", "", ""];
      return gap
        ? [step.label, step.reached, gap.continued, gap.stopped, percent(gap.stopped, gap.reached) ?? "", gap.inProgress, gap.unknown]
        : [step.label, step.reached, "", "", "", "", ""];
    }),
  };
}

/** What the Community page counts people doing. */
export const ACTS = ["read", "reacted", "commented", "posted"] as const;
export type Act = (typeof ACTS)[number];

/** Where each form that was asked for got to. Every form is in exactly one, so they add up to all of them. */
export const OUTCOMES = ["sent", "draft", "opened", "unopened", "unknown"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** How long after the session a form was sent. */
export const SOONNESS = ["day", "three_days", "week", "later"] as const;
export type Soonness = (typeof SOONNESS)[number];
