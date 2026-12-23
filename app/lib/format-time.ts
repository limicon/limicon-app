/**
 * Formats session times for one viewer's time zone. Every formatter names its zone and locale,
 * so the server and the browser render the same text and hydration matches. When the text
 * differs, React rebuilds the whole page in the browser. The exception is Havana, where the
 * server and Chrome have different rules for its winter time.
 */
import { instantToZoned } from "~/lib/zoned-time";

const LOCALE = "en-US";

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A shared formatter: making one is slow, and the schedule formats a time for every session. */
function formatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let found = formatters.get(key);
  if (!found) {
    found = new Intl.DateTimeFormat(LOCALE, options);
    formatters.set(key, found);
  }
  return found;
}

/** Writes Greenwich Mean Time as "GMT": for British and Irish zones, some browsers say "GMT+0" and the server "GMT". */
export function plainGmt(text: string): string {
  return text.replace(/GMT\+0(?![\d:])/g, "GMT");
}

/** The viewer's calendar day for an instant, such as "2027-03-17", for grouping. */
export function dayKey(instant: Date, zone: string): string {
  return instantToZoned(new Date(instant), zone).date;
}

/** A day heading, such as "Wednesday, March 17". */
export function dayHeading(key: string): string {
  // Noon UTC on that date is the same calendar day everywhere, so format it in UTC.
  return formatter({ timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })
    .format(new Date(`${key}T12:00:00Z`));
}

/** A start and end time, such as "12:00 – 1:30 PM", with the day when it ends on a later one. */
export function timeRange(start: Date, end: Date, zone: string): string {
  const sameDay = dayKey(start, zone) === dayKey(end, zone);
  const format = formatter({
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
    ...(sameDay ? {} : { weekday: "short" }),
  });
  return format.formatRange(new Date(start), new Date(end));
}

/** A full date and time range, such as "Wednesday, March 17, 12:00 – 1:30 PM EDT". */
export function fullTimeRange(start: Date, end: Date, zone: string): string {
  const format = formatter({
    timeZone: zone,
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return plainGmt(format.formatRange(new Date(start), new Date(end)));
}

/** A full date and time, such as "Wednesday, March 17, 12:00 PM EDT". */
export function fullTime(at: Date, zone: string): string {
  return plainGmt(
    formatter({ timeZone: zone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })
      .format(new Date(at)),
  );
}

/** A zone's short name at an instant, such as "EDT", or "GMT+5:30" where it has none. */
export function zoneAbbreviation(zone: string, at: Date): string {
  const name = formatter({ timeZone: zone, timeZoneName: "short" })
    .formatToParts(new Date(at))
    .find((part) => part.type === "timeZoneName")?.value;
  return name ? plainGmt(name) : zone;
}

/** A zone's name as people read it, such as "America/New York". */
export function zoneName(zone: string): string {
  return zone.replaceAll("_", " ");
}
