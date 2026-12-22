/**
 * Tells hosts when the time they choose overlaps a session already on the calendar
 * (docs/feature-sessions.md → Overlapping sessions). It's a heads-up: overlaps are allowed.
 */
import { LENGTH_MAX } from "~/lib/session-form";
import { isValidTimeZone, zonedToInstant } from "~/lib/zoned-time";

/** A session on the calendar during the time a host chose. Times are ISO strings. */
export type OverlappingSession = { id: string; title: string; startsAt: string; endsAt: string };

/** `key` says which time the answer is for, so a late answer about an earlier choice is ignored. */
export type OverlapAnswer = { key: string; sessions: OverlappingSession[] };

export type ChosenTime = { date: string; start: string; lengthMinutes: string; timeZone: string };

/** How long a session with no length yet is taken to run, the form's own starting length. */
const ASSUMED_MINUTES = 60;

/** When the chosen session runs, or null until its date and start time are both filled in and real. */
export function chosenWindow({ date, start, lengthMinutes, timeZone }: ChosenTime): { startsAt: Date; endsAt: Date } | null {
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(start) || !isValidTimeZone(timeZone)) return null;
  const startsAt = zonedToInstant(date, start, timeZone);
  if (startsAt === "nonexistent" || Number.isNaN(startsAt.getTime())) return null;
  const typed = /^\d{1,4}$/.test(lengthMinutes) ? Number(lengthMinutes) : 0;
  const minutes = typed > 0 ? Math.min(typed, LENGTH_MAX) : ASSUMED_MINUTES;
  return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000) };
}

/** The address that answers what overlaps the chosen time, or null while there's no time to ask about. */
export function overlapQuery(time: ChosenTime, sessionId: string | null): string | null {
  if (!chosenWindow(time)) return null;
  const query = new URLSearchParams({ date: time.date, start: time.start, length: time.lengthMinutes, zone: time.timeZone });
  if (sessionId) query.set("session", sessionId);
  return query.toString();
}

/**
 * Names what a host was told: this start time overlaps these sessions. They aren't told the same
 * thing twice in one visit, but are when they choose another time that overlaps, or when another
 * session has since been published at theirs.
 */
export function noticeKey(startsAt: Date, sessions: readonly { id: string }[]): string {
  return [startsAt.toISOString(), ...sessions.map((s) => s.id).sort()].join("|");
}
