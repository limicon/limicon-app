/**
 * Reads the Limicon Admin Google calendar's events as the app's own (docs/feature-calendaring.md → The
 * Organizing Team's events): the rules apart from the database and Google. `googleAdminEvent` in
 * admin-events.ts goes the other way.
 */
import { dateAt, EVENT_DESCRIPTION_MAX, EVENT_PLACE_MAX, EVENT_TITLE_MAX, instantOn, readLink, REPEATS, ruleCore, type EventRule, type Repeat } from "./admin-events";
import { addDays } from "./calendar";
import { dayKey } from "./format-time";
import { normalizeEmail } from "./validation";
import { instantToZoned, isValidTimeZone, zonedToInstant } from "./zoned-time";

type GoogleTime = { date?: string; dateTime?: string; timeZone?: string };
/** An event as Google gives it, a repeating one with its rule, or one date of it that was changed or removed. */
export type GoogleItem = {
  id: string;
  status?: string;
  updated?: string;
  summary?: string;
  description?: string;
  location?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  start?: GoogleTime;
  end?: GoogleTime;
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: GoogleTime;
  attendees?: { email?: string; resource?: boolean; responseStatus?: string }[];
  creator?: { email?: string };
  colorId?: string;
  reminders?: unknown;
  transparency?: string;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** A description as plain text. Google's own editor writes HTML. */
export function plainText(html: string): string {
  if (!/<\/?[a-z][^>]*>|&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(html)) return html.replace(/\r\n/g, "\n").trim();
  return html
    .replace(/\r?\n/g, "\n")
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/gis, (_, href: string, text: string) => (text.replace(/<[^>]*>/g, "").trim() === href || !text.trim() ? href : `${text} (${href})`))
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const cap = (text: string, max: number) => [...text].slice(0, max).join("");

/** An instant from Google, which gives an offset, or a clock time in the zone beside it. */
function instant(time: GoogleTime, zone: string): Date | null {
  if (time.date) return instantOn(time.date, "00:00", zone);
  if (!time.dateTime) return null;
  if (/(Z|[+-]\d\d:?\d\d)$/i.test(time.dateTime)) return new Date(time.dateTime);
  const at = zonedToInstant(time.dateTime.slice(0, 10), time.dateTime.slice(11, 16), zone);
  return at === "nonexistent" ? null : at;
}

const zoneOf = (time: GoogleTime | undefined, fallback: string) => (time?.timeZone && isValidTimeZone(time.timeZone) ? time.timeZone : fallback);

/** What an event says about where to meet: the app's link opens the description and fills the location, and Google may add a Meet link. */
function readWhere(item: GoogleItem): { meetingLink: string | null; place: string | null; description: string | null } {
  const text = plainText(item.description ?? "");
  const join = /^Join: (\S+)[ \t]*(?:\n+|$)/.exec(text);
  const joinLink = join ? readLink(join[1]!) : null;
  const location = item.location?.trim() ?? "";
  const locationLink = /^https?:\/\//i.test(location) ? readLink(location) : null;
  const video = item.hangoutLink ?? item.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri;
  const meetingLink = locationLink ?? joinLink ?? (video ? readLink(video) : null);
  return {
    meetingLink: meetingLink && meetingLink.length <= 2000 ? meetingLink : null,
    place: locationLink ? null : cap(location, EVENT_PLACE_MAX) || null,
    description: cap(joinLink ? text.slice(join![0].length) : text, EVENT_DESCRIPTION_MAX).trim() || null,
  };
}

/** A rule's text without what doesn't change its dates, and its end apart. */
function splitRule(rule: string, date: string) {
  const parts = new Map(rule.split(";").map((part) => part.toUpperCase().split("=") as [string, string]));
  const [until, count] = [parts.get("UNTIL"), parts.get("COUNT")];
  for (const key of ["UNTIL", "COUNT", "WKST"]) parts.delete(key);
  if (parts.get("INTERVAL") === "1") parts.delete("INTERVAL");
  if (parts.get("FREQ") === "WEEKLY" && parts.get("BYDAY") === WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()]) parts.delete("BYDAY");
  return { core: [...parts].map(([k, v]) => `${k}=${v}`).sort().join(";"), until, count };
}
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const dashed = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
/** A date or time in a rule, such as 20270317, 20270317T130000Z or 20270317T090000. */
function compactInstant(value: string, zone: string): Date {
  if (!value.includes("T")) return instantOn(dashed(value), "00:00", zone);
  const time = `${value.slice(9, 11)}:${value.slice(11, 13)}`;
  return value.endsWith("Z") ? new Date(`${dashed(value)}T${time}:${value.slice(13, 15)}Z`) : instantOn(dashed(value), time, zone);
}

/** How an event repeats, or null when it does in a way the app can't hold. */
export function readRecurrence(lines: string[] | undefined, startsAt: Date, zone: string): Pick<EventRule, "repeat" | "repeatUntil" | "skipped"> | null {
  if (!lines?.length) return { repeat: null, repeatUntil: null, skipped: [] };
  const rules = lines.filter((l) => /^RRULE:/i.test(l));
  const exceptions = lines.filter((l) => /^EXDATE/i.test(l));
  if (rules.length !== 1 || rules.length + exceptions.length < lines.length) return null;
  const first = instantToZoned(startsAt, zone);
  const { core, until, count } = splitRule(rules[0]!.slice(6), first.date);
  const repeat: Repeat | undefined = REPEATS.find((r) => splitRule(ruleCore(r, first.date), first.date).core === core);
  if (!repeat) return null;
  let repeatUntil: string | null = null;
  if (count) repeatUntil = dateAt(repeat, first.date, Math.max(0, Number(count) - 1));
  else if (until) {
    const at = compactInstant(until, zone);
    const day = until.includes("T") ? dayKey(at, zone) : dashed(until);
    repeatUntil = until.includes("T") && instantOn(day, first.time, zone) > at ? addDays(day, -1) : day;
  }
  const skipped = exceptions.flatMap((line) => {
    const colon = line.indexOf(":");
    const named = /TZID=([^;:]+)/i.exec(line.slice(0, colon))?.[1];
    const from = named && isValidTimeZone(named) ? named : zone;
    return line.slice(colon + 1).split(",").filter((v) => /^\d{8}/.test(v)).map((v) => (v.includes("T") ? dayKey(compactInstant(v, from), zone) : dashed(v)));
  });
  return { repeat, repeatUntil, skipped: [...new Set(skipped)].sort() };
}

export type ReadEvent = { title: string; startsAt: Date; endsAt: Date; timeZone: string; allDay: boolean; meetingLink: string | null; place: string | null; description: string | null };

/** What an event on Google says, apart from how it repeats and who's invited. `zone` is for whole days, which have none. Null when it has no time. */
export function readGoogleEvent(item: GoogleItem, zone: string): ReadEvent | null {
  const timeZone = zoneOf(item.start, zone);
  const [startsAt, end] = [item.start && instant(item.start, timeZone), item.end && instant(item.end, timeZone)];
  if (!startsAt || Number.isNaN(startsAt.getTime())) return null;
  // Google allows one with no length; the app doesn't.
  const endsAt = end && end > startsAt ? end : new Date(startsAt.getTime() + 5 * 60_000);
  return { title: cap((item.summary ?? "").replace(/\s+/g, " ").trim(), EVENT_TITLE_MAX) || "(No title)", startsAt, endsAt, timeZone, allDay: Boolean(item.start?.date), ...readWhere(item) };
}

/** The addresses invited, without rooms and calendars. */
export const attendeeEmails = (item: GoogleItem): string[] =>
  [...new Set((item.attendees ?? []).filter((a) => !a.resource && !a.email?.endsWith("calendar.google.com")).map((a) => normalizeEmail(a.email ?? "")).filter((e): e is string => Boolean(e)))].sort();

export type Snapshot = { title: string; where: string; when: string; recurrence: string };

/** What Google holds for an event, in parts, to tell whether it has changed since. Answers to an invitation change nothing here. */
export function snapshotOf(item: GoogleItem, zone: string): Snapshot {
  const at = (time: GoogleTime | undefined) => (time?.date ? time.date : time ? (instant(time, zoneOf(time, zone))?.toISOString() ?? "") : "");
  return {
    title: item.summary?.trim() ?? "",
    where: JSON.stringify([item.location?.trim() ?? "", item.description?.trim() ?? "", item.hangoutLink ?? ""]),
    when: JSON.stringify([at(item.start), at(item.end), item.start?.timeZone ?? ""]),
    recurrence: [...(item.recurrence ?? [])].sort().join("\n"),
  };
}

/** One date of a repeating event has the event's id on Google followed by when it was to start. */
const INSTANCE = /^(.+)_(\d{8}(?:T\d{6}Z)?)$/;
export const masterOf = (googleId: string): string | null => INSTANCE.exec(googleId)?.[1] ?? null;

/** The date a changed or removed date of a repeating event had, in the event's zone. */
export function instanceDay(item: { id: string; originalStartTime?: GoogleTime }, zone: string): string | null {
  const original = item.originalStartTime;
  if (original?.date) return original.date;
  if (original?.dateTime) return dayKey(instant(original, zoneOf(original, zone)) ?? new Date(0), zone);
  const stamp = INSTANCE.exec(item.id)?.[2];
  return stamp ? (stamp.includes("T") ? dayKey(compactInstant(stamp, zone), zone) : dashed(stamp)) : null;
}
