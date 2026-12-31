/**
 * The rules behind the console's Insights pages (docs/feature-analytics.md → How drop-off is
 * measured): the dates a page covers, when a group is too small for a figure, and the arithmetic of
 * a funnel. Pure functions, so the pages, the downloads and the daily totals all count alike.
 */
import { addDays, parseDate } from "~/lib/calendar";
import { SESSION_TYPES } from "~/lib/session-form";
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

// --- Sessions offered against sessions wanted ---------------------------------------------------

/** One session's part in it. `weekday` is 1 for Monday, and it and `hour` are Toronto's. */
export type DemandSession = { types: string[]; weekday: number; hour: number; showsWhoCame: boolean; rsvps: number; came: number };

/** `rsvps` over `sessions` is how wanted they are. `came` is out of `expected`, the RSVPs to sessions that show who came. */
export type DemandRow = { label: string; sessions: number; rsvps: number; came: number; expected: number };
export type DemandTables = { all: DemandRow; empty: number; byType: DemandRow[]; byWeekday: DemandRow[]; byTime: DemandRow[] };

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TIMES = ["Midnight to 6 am", "6 am to noon", "Noon to 6 pm", "6 pm to midnight"];

/** Adds sessions up by type, weekday and time of day. What nobody offers stays in, as a gap. One of two types counts in both. */
export function sumDemand(sessions: DemandSession[]): DemandTables {
  const row = (label: string, some: DemandSession[]): DemandRow => {
    const total = (value: (s: DemandSession) => number) => some.reduce((sum, s) => sum + value(s), 0);
    return { label, sessions: some.length, rsvps: total((s) => s.rsvps), came: total((s) => (s.showsWhoCame ? s.came : 0)), expected: total((s) => (s.showsWhoCame ? s.rsvps : 0)) };
  };
  return {
    all: row("All sessions", sessions),
    empty: sessions.filter((s) => s.rsvps === 0).length,
    byType: SESSION_TYPES.map(({ value, label }) => row(label, sessions.filter((s) => s.types.includes(value)))),
    byWeekday: WEEKDAYS.map((label, i) => row(label, sessions.filter((s) => s.weekday === i + 1))),
    byTime: TIMES.map((label, i) => row(label, sessions.filter((s) => Math.floor(s.hour / 6) === i))),
  };
}

/** RSVPs per session, to one decimal, or null without a session. */
export const perSession = ({ rsvps, sessions }: DemandRow) => (sessions === 0 ? null : Math.round((rsvps / sessions) * 10) / 10);

/** A group with fewer sessions than this isn't named as most wanted, since one popular session would decide it. */
const WANTED_MIN = 3;

/** The group with the most RSVPs per session, or null until two groups have enough sessions to compare, or when they tie. */
export function mostWanted(rows: DemandRow[]): DemandRow | null {
  const [first, second] = rows.filter((row) => row.sessions >= WANTED_MIN).sort((a, b) => b.rsvps / b.sessions - a.rsvps / a.sessions);
  return first && second && perSession(first)! > perSession(second)! ? first : null;
}

// --- Coming back --------------------------------------------------------------------------------

/** A ticket holder's visits: when they got the ticket, first came into the Members area, and the Mondays of the weeks they came in. */
export type Visitor = { ticket: Date; counted: boolean; first: Date | null; weeks: string[] };

/** How many weeks after their first people are followed. */
export const RETURN_WEEKS = 6;
/** How long someone has before they count as not having come in, as in the registration funnel. */
const COME_IN_DAYS = 7;

export type Returning = {
  holders: number;
  came: number;
  /** Got their ticket in the last 7 days and hasn't come in yet. */
  waiting: number;
  /** Has had longer than that and hasn't come in: who a welcome email might help. */
  never: number;
  /** Isn't counted, or had their first week before recording began. */
  unknown: number;
  /** How soon people first came in, of those whose ticket came after recording began. */
  soon: { day: number; week: number; later: number };
  /** For each week after someone's first, how many have reached the end of it, and how many of them came in during it. */
  weeks: { reached: number; back: number }[];
};

/** The counts behind it, flat, so they can be added up and kept. Weeks that begin after `endsOn` aren't followed, since nobody's expected back once Limicon is over. */
export function returningCounts(people: readonly Visitor[], since: Date, now: Date, endsOn: string | null = null): Record<string, number> {
  const counts: Record<string, number> = { holders: people.length, came: 0, waiting: 0, never: 0, unknown: 0, day: 0, week: 0, later: 0 };
  for (let k = 1; k <= RETURN_WEEKS; k++) Object.assign(counts, { [`reached:${k}`]: 0, [`back:${k}`]: 0 });
  const thisWeek = weeksUpTo(instantToZoned(now, TEAM_ZONE).date, 1)[0]!;
  for (const { ticket, counted, first, weeks } of people) {
    if (!first) {
      const over = ticket.getTime() + COME_IN_DAYS * DAY;
      counts[!counted || over < since.getTime() ? "unknown" : over > now.getTime() ? "waiting" : "never"]!++;
      continue;
    }
    counts.came!++;
    if (ticket >= since) {
      const days = (first.getTime() - ticket.getTime()) / DAY;
      counts[days <= 1 ? "day" : days <= COME_IN_DAYS ? "week" : "later"]!++;
    }
    // Whoever has since turned off being counted would look as if they never came back.
    if (!counted) continue;
    for (let k = 1; k <= RETURN_WEEKS; k++) {
      const week = addDays(weeks[0]!, 7 * k);
      if (week >= thisWeek || (endsOn !== null && week > endsOn)) break;
      counts[`reached:${k}`]!++;
      if (weeks.includes(week)) counts[`back:${k}`]!++;
    }
  }
  return counts;
}

export function readReturning(counts: Record<string, number>): Returning {
  const of = (key: string) => counts[key] ?? 0;
  return {
    holders: of("holders"), came: of("came"), waiting: of("waiting"), never: of("never"), unknown: of("unknown"),
    soon: { day: of("day"), week: of("week"), later: of("later") },
    weeks: Array.from({ length: RETURN_WEEKS }, (_, i) => ({ reached: of(`reached:${i + 1}`), back: of(`back:${i + 1}`) })),
  };
}

// --- How people heard about Limicon -------------------------------------------------------------

/** What an answer in someone's own words is taken to mean. An answer naming two counts in both. */
const HEARD = [
  { label: "Came before", words: /\b(attended|participated|came|went|been|joined|hosted) .{0,40}\b(before|last|previous|past|every|first|since|20\d\d)|\b(last|previous|past|prior|earlier) (year|limicon|edition|time)|\b(returning|alum\w*|20(1\d|2[0-6]))\b/i },
  { label: "A friend or someone they know", words: /\b(friends?|colleagues?|co-?workers?|partner|wife|husband|spouse|sister|brother|family|mother|father|mom|dad|daughter|son|teacher|mentor|coach|therapist|neighbou?r|word of mouth|told me|invited|invitation|recommend\w*|referr\w*)\b/i },
  { label: "Email or newsletter", words: /\b(e-?mails?|newsletters?|mailing list|substack)\b/i },
  { label: "Social media", words: /\b(social media|facebook|fb|instagram|insta|ig|linkedin|twitter|tweet\w*|tiktok|reddit|bluesky|threads|discord|whatsapp|telegram|signal)\b/i },
  { label: "Podcast or video", words: /\b(podcasts?|youtube|videos?|episodes?|interview)\b/i },
  { label: "Web search or online", words: /\b(google[d]?|search\w*|online|internet|website|web)\b/i },
  { label: "Another event or community", words: /\b(events?|conferences?|festivals?|gatherings?|community|communities|retreats?|workshops?|course|meetup|liminal|emerge|stoa)\b/i },
] as const;

export type HeardCounts = { answered: number; groups: { label: string; people: number }[]; other: number };

/** Sorts answers by the words in them. `other` is those none of the groups' words are in. */
export function sortHeard(answers: readonly string[]): HeardCounts {
  return {
    answered: answers.length,
    groups: HEARD.map(({ label, words }) => ({ label, people: answers.filter((answer) => words.test(answer)).length })),
    other: answers.filter((answer) => !HEARD.some(({ words }) => words.test(answer))).length,
  };
}

// --- Needs attention ----------------------------------------------------------------------------

/** How far back refused forms and failed links are looked at, so a warning goes once what caused it is fixed. */
export const ATTENTION_DAYS = 14;
/** How long after a session its harvests are given before too few is a warning. */
export const HARVEST_DAYS = 3;

const FORM_NAMES = { registration: "registration", session: "Host a Session", profile: "profile", host: "Host Feedback", harvest: "Session Participant Feedback", content: "session content" };
const FORM_PAGES: Partial<Record<keyof typeof FORM_NAMES, string>> = { registration: "registration", session: "sessions" };

export type AttentionFacts = {
  /** Titles of sessions in the next 48 hours without a meeting link, and in the next 7 days without RSVPs. */
  withoutLink: string[];
  quiet: string[];
  /** By form and question, the people sent back to it, of all those that form was sent back to. */
  refused: { form: keyof typeof FORM_NAMES; field: string; people: number; all: number }[];
  links: { failed: number; worked: number };
  /** Saved their answers and stopped before paying. */
  unpaid: { stopped: number; of: number };
  neverCame: { people: number; of: number };
  harvests: { sent: number; of: number };
};
export type Attention = { key: string; text: string; to: string; names?: string[] };

/** What's worth acting on, most pressing first. Shares need at least 10 people, so one or two never raise one. */
export function needsAttention({ withoutLink, quiet, refused, links, unpaid, neverCame, harvests }: AttentionFacts): Attention[] {
  const over = (part: number, whole: number, share: number) => whole >= RATE_MIN && part / whole > share;
  const page = (name: string) => `/admin/insights/${name}`;
  const signIns = links.failed + links.worked;
  const found: (Attention | false)[] = [
    withoutLink.length > 0 && {
      key: "link", names: withoutLink, to: page("sessions"),
      text: `${withoutLink.length} ${withoutLink.length === 1 ? "session starts" : "sessions start"} in the next 48 hours without a meeting link.`,
    },
    over(links.failed, signIns, 0.1) && {
      key: "sign-in", to: page("registration"),
      text: `${countOf(links.failed, signIns)} sign-ins in the last ${ATTENTION_DAYS} days failed, because the link had expired, was already used or was incomplete.`,
    },
    ...refused.map((r) => r.people >= RATE_MIN && over(r.people, r.all, 1 / 3) && {
      key: `${r.form}:${r.field}`, to: page(FORM_PAGES[r.form] ?? "forms"),
      text: `“${r.field}” may be confusing: of the people whose ${FORM_NAMES[r.form]} form was sent back in the last ${ATTENTION_DAYS} days, ${countOf(r.people, r.all)} had to fix it.`,
    }),
    over(unpaid.stopped, unpaid.of, 0.2) && { key: "unpaid", to: page("registration"), text: `${countOf(unpaid.stopped, unpaid.of)} people who saved their registration answers stopped before paying.` },
    over(neverCame.people, neverCame.of, 0.15) && {
      key: "never", to: page("registration"), text: `${countOf(neverCame.people, neverCame.of)} ticket holders have had a ticket for over a week and haven't opened the Members area.`,
    },
    quiet.length > 0 && {
      key: "quiet", names: quiet, to: page("sessions"), text: `${quiet.length} ${quiet.length === 1 ? "session" : "sessions"} in the next 7 days ${quiet.length === 1 ? "has" : "have"} no RSVPs.`,
    },
    harvests.of >= RATE_MIN && harvests.sent / harvests.of < 0.3 && { key: "harvests", to: page("forms"), text: `${countOf(harvests.sent, harvests.of)} Session Participant Feedback forms were sent, for sessions that ended at least ${HARVEST_DAYS} days ago.` },
  ];
  return found.filter((item) => item !== false);
}
