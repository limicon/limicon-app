/** The Organizing Team's calendar (docs/feature-admin-console.md → Calendar): the rules apart from the database and Google. */
import { fold } from "./admin-tags";
import { addDays, addMonths, clockMinutes, monthStart, parseDate } from "./calendar";
import { dayKey } from "./format-time";
import type { GoogleEvent } from "./google-calendar";
import { normalizeEmail } from "./validation";
import { instantToZoned, isValidTimeZone, zonedToInstant } from "./zoned-time";

export const EVENT_TITLE_MAX = 200;
export const EVENT_DESCRIPTION_MAX = 8000;
export const EVENT_PLACE_MAX = 500;
/** The longest an all-day event can be from its form, in days. */
const ALL_DAY_MAX = 60;
/** Guests, a group counting once. */
export const EVENT_GUESTS_MAX = 50;

/** How long an event can be, in minutes, as its form offers. */
export const DURATIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480] as const;

export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const left = minutes % 60;
  return [hours ? `${hours} ${hours === 1 ? "hour" : "hours"}` : "", left ? `${left} minutes` : ""].filter(Boolean).join(" ");
}

/** Who's invited: an admin, one of the inbox's groups, or an address. `key` is what the form posts. */
export type EventGuest = { key: string; name: string; kind: "person" | "group" | "email"; people?: number };
export type GuestRef = { profileId: string } | { groupId: string } | { email: string };

export const REPEATS = ["daily", "weekly", "biweekly", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];

/** When an event happens: its first time, and how it repeats. */
export type EventRule = {
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  repeat: Repeat | null;
  /** The last day it can happen on, in its zone, or null to keep going. */
  repeatUntil: string | null;
  /** Dates taken out of it. */
  skipped: string[];
  /** On whole days: it starts and ends at midnight in its zone, and shows on the same dates in every zone. */
  allDay?: boolean;
};

/** One event, or one date of a repeating one. */
export type AdminEvent = {
  id: string;
  /** Its date in its own zone, which tells a repeating event's dates apart. */
  on: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  repeat: Repeat | null;
  repeatUntil: string | null;
  allDay?: boolean;
  meetingLink: string | null;
  /** Somewhere to meet, such as a room. */
  place?: string | null;
  description: string | null;
  createdBy: string | null;
  guests: EventGuest[];
};

export type EventInput = { title: string; startsAt: Date; endsAt: Date; timeZone: string; allDay?: boolean; meetingLink: string | null; place?: string | null; description: string | null; guests: GuestRef[]; repeat: Repeat | null; repeatUntil: string | null };
export type EventErrors = Partial<Record<"title" | "when" | "repeat" | "guests" | "meetingLink" | "place" | "description", string>>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function readGuest(key: string): GuestRef | null {
  const at = key.indexOf(":");
  const [kind, value] = [key.slice(0, at), key.slice(at + 1)];
  if (kind === "email") {
    const email = normalizeEmail(value);
    return email ? { email } : null;
  }
  if (!UUID.test(value)) return null;
  return kind === "person" ? { profileId: value.toLowerCase() } : kind === "group" ? { groupId: value.toLowerCase() } : null;
}

/**
 * Guests matching what's typed: each word typed starts a word of the name, in order, so "org team"
 * finds Organizing Team. Groups come first.
 */
export function matchGuests(options: readonly EventGuest[], typed: string, chosen: readonly string[]): EventGuest[] {
  const words = fold(typed.trim().replace(/^@/, "")).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return options
    .filter((option) => {
      if (chosen.includes(option.key)) return false;
      const name = fold(option.name).split(/[\s-]+/);
      let from = 0;
      return words.every((word) => {
        const at = name.findIndex((part, i) => i >= from && part.startsWith(word));
        from = at + 1;
        return at >= 0;
      });
    })
    .sort((a, b) => Number(b.kind === "group") - Number(a.kind === "group"));
}

/** A meeting link as typed, with https:// added when it has none. Null for anything that isn't a web address. */
export function readLink(value: string): string | null {
  const typed = value.trim();
  const url = URL.canParse(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
    ? new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`)
    : null;
  return url && /^https?:$/.test(url.protocol) && url.hostname.includes(".") && !/\s/.test(typed) ? url.toString() : null;
}

/** Reads an event's form: its date, clock time and length are in the posted `zone`, the one the form showed. */
export function checkEvent(form: FormData): { ok: true; event: EventInput } | { ok: false; errors: EventErrors } {
  const text = (name: string) => (typeof form.get(name) === "string" ? (form.get(name) as string).trim() : "");
  const errors: EventErrors = {};

  const title = text("title").replace(/\s+/g, " ");
  if (!title) errors.title = "Give the event a title.";
  else if ([...title].length > EVENT_TITLE_MAX) errors.title = `Keep the title to ${EVENT_TITLE_MAX} characters.`;

  const [date, time, zone, minutes] = [text("date"), text("time").slice(0, 5), text("zone"), Number(text("minutes"))];
  const allDay = text("allDay") === "on";
  let startsAt: Date | null = null;
  let endsAt: Date | null = null;
  if (allDay) {
    const [first, last] = [parseDate(date), parseDate(text("lastDay") || date)];
    if (!first || !/^20/.test(first) || !last || !isValidTimeZone(zone)) errors.when = "Choose the first and last day.";
    else if (last < first) errors.when = "The last day is before the first.";
    else if (last > addDays(first, ALL_DAY_MAX)) errors.when = `Keep an all-day event to ${ALL_DAY_MAX} days.`;
    else [startsAt, endsAt] = [instantOn(first, "00:00", zone), instantOn(addDays(last, 1), "00:00", zone)];
  } else if (!/^20\d\d-\d\d-\d\d$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !isValidTimeZone(zone) || Number.isNaN(Date.parse(date))) {
    errors.when = "Choose a date and a start time.";
  } else if (!Number.isInteger(minutes) || minutes < 5 || minutes > 7 * 24 * 60) {
    errors.when = "Choose how long it lasts.";
  } else {
    const start = zonedToInstant(date, time, zone);
    if (start === "nonexistent") errors.when = "The clocks skip that time on that day. Choose another.";
    else [startsAt, endsAt] = [start, new Date(start.getTime() + minutes * 60_000)];
  }

  const repeat = REPEATS.find((r) => r === text("repeat")) ?? null;
  const until = repeat ? text("until") : "";
  if (until && parseDate(until) === null) errors.repeat = "Choose the last day, or leave it empty.";
  else if (until && startsAt && until < date) errors.repeat = "The last day is before the first.";
  else if (until && startsAt && until > addDays(date, 5 * 366)) errors.repeat = "Choose a last day within five years, or leave it empty.";

  const keys = [...new Set(form.getAll("guest").map(String))];
  const guests = keys.map(readGuest).filter((g): g is GuestRef => g !== null);
  if (guests.length < keys.length) errors.guests = "One of those guests isn't a name, a group or an email address.";
  else if (guests.length > EVENT_GUESTS_MAX) errors.guests = `Invite up to ${EVENT_GUESTS_MAX} guests. A group counts as one.`;

  const typedLink = text("meetingLink");
  const meetingLink = typedLink ? readLink(typedLink) : null;
  if (typedLink && (!meetingLink || meetingLink.length > 2000)) errors.meetingLink = "Enter the whole link, such as https://zoom.us/j/123456789.";

  const place = text("place").replace(/\s+/g, " ");
  if ([...place].length > EVENT_PLACE_MAX) errors.place = `Keep the place to ${EVENT_PLACE_MAX} characters.`;

  const description = text("description").replace(/\r\n/g, "\n");
  if ([...description].length > EVENT_DESCRIPTION_MAX) errors.description = `Keep the description to ${EVENT_DESCRIPTION_MAX} characters.`;

  if (Object.keys(errors).length || !startsAt || !endsAt) return { ok: false, errors };
  return { ok: true, event: { title, startsAt, endsAt, timeZone: zone, allDay, meetingLink, place: place || null, description: description || null, guests, repeat, repeatUntil: until || null } };
}

/** The minutes after midnight something takes up on `day` in `zone`, or null when it isn't on it. One that runs past midnight is cut at it. */
export function onDay(item: { startsAt: Date | string; endsAt: Date | string }, day: string, zone: string): { start: number; end: number } | null {
  const [starts, ends] = [instantToZoned(new Date(item.startsAt), zone), instantToZoned(new Date(item.endsAt), zone)];
  if (starts.date > day || ends.date < day || (ends.date === day && ends.time === "00:00" && starts.date < day)) return null;
  return { start: starts.date < day ? 0 : clockMinutes(starts.time), end: ends.date > day ? 1440 : clockMinutes(ends.time) };
}

/** The days something touches in `zone`, up to `limit`. */
export function daysOf(item: { startsAt: Date | string; endsAt: Date | string }, zone: string, limit = 42): string[] {
  const days = [dayKey(new Date(item.startsAt), zone)];
  while (days.length < limit) {
    const next = addDays(days.at(-1)!, 1);
    if (!onDay(item, next, zone)) break;
    days.push(next);
  }
  return days;
}

/** Whether two things share any time. One that ends as the other starts doesn't. */
export const overlaps = (a: { startsAt: Date | string; endsAt: Date | string }, b: { startsAt: Date | string; endsAt: Date | string }) =>
  new Date(a.startsAt) < new Date(b.endsAt) && new Date(b.startsAt) < new Date(a.endsAt);

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const STEP = { daily: 1, weekly: 7, biweekly: 14 } as const;

/** Which of its weekday in the month a date is: 1 to 4, or -1 for a fifth, which means the last. */
const weekOfMonth = (date: string) => (Number(date.slice(8)) > 28 ? -1 : Math.ceil(Number(date.slice(8)) / 7));

/** The date `k` repeats after `first`. Monthly keeps the weekday, as in the third Thursday. */
export function dateAt(repeat: Repeat, first: string, k: number): string {
  if (repeat !== "monthly") return addDays(first, k * STEP[repeat]);
  const week = weekOfMonth(first);
  const weekday = (dayNumber(first) + 4) % 7;
  const month = addMonths(first, k);
  if (week === -1) {
    const last = addDays(addMonths(month, 1), -1);
    return addDays(last, -((((dayNumber(last) + 4) % 7) - weekday + 7) % 7));
  }
  return addDays(month, ((weekday - ((dayNumber(month) + 4) % 7) + 7) % 7) + (week - 1) * 7);
}

/** How many repeats after `first` a date is, rounded down. */
function indexOf(repeat: Repeat, first: string, date: string): number {
  if (repeat !== "monthly") return Math.floor((dayNumber(date) - dayNumber(first)) / STEP[repeat]);
  const months = (Number(date.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(first.slice(5, 7));
  return dateAt(repeat, first, months) > date ? months - 1 : months;
}

/** A clock time on a date, an hour later where the clocks skip it. */
export function instantOn(date: string, time: string, zone: string): Date {
  const at = zonedToInstant(date, time, zone);
  return at === "nonexistent" ? (zonedToInstant(date, `${String(Number(time.slice(0, 2)) + 1).padStart(2, "0")}${time.slice(2)}`, zone) as Date) : at;
}

/** How many days an all-day event covers. */
const daysLong = (rule: Pick<EventRule, "startsAt" | "endsAt" | "timeZone">) =>
  Math.max(1, dayNumber(instantToZoned(rule.endsAt, rule.timeZone).date) - dayNumber(instantToZoned(rule.startsAt, rule.timeZone).date));

/** The first and last day of an all-day event, or of one date of it. */
export const wholeDays = (event: { on: string; endsAt: Date | string; timeZone: string }) => ({ first: event.on, last: dayKey(new Date(new Date(event.endsAt).getTime() - 1), event.timeZone) });

/** An all-day event's times in another zone, on the same dates. */
export function inZone<T extends Pick<EventInput, "startsAt" | "endsAt" | "timeZone" | "allDay">>(event: T, zone: string): T {
  if (!event.allDay || event.timeZone === zone) return event;
  const day = instantToZoned(event.startsAt, event.timeZone).date;
  return { ...event, startsAt: instantOn(day, "00:00", zone), endsAt: instantOn(addDays(day, daysLong(event)), "00:00", zone), timeZone: zone };
}

/** The times an event happens that touch `from` to `to`, soonest first. */
export function occurrences(rule: EventRule, range: { from: Date; to: Date }): { on: string; startsAt: Date; endsAt: Date }[] {
  const first = instantToZoned(rule.startsAt, rule.timeZone);
  const length = rule.endsAt.getTime() - rule.startsAt.getTime();
  const { repeat } = rule;
  if (!repeat) return rule.startsAt < range.to && rule.endsAt > range.from ? [{ on: first.date, startsAt: rule.startsAt, endsAt: rule.endsAt }] : [];
  const found: { on: string; startsAt: Date; endsAt: Date }[] = [];
  // Starts a little early, for one that began before `from` and is still going.
  for (let k = Math.max(0, indexOf(repeat, first.date, dayKey(new Date(range.from.getTime() - length), rule.timeZone)) - 1); ; k++) {
    const on = dateAt(repeat, first.date, k);
    if (rule.repeatUntil && on > rule.repeatUntil) break;
    const startsAt = instantOn(on, first.time, rule.timeZone);
    if (startsAt >= range.to) break;
    // Whole days aren't all as long when the clocks change.
    const endsAt = rule.allDay ? instantOn(addDays(on, daysLong(rule)), "00:00", rule.timeZone) : new Date(startsAt.getTime() + length);
    if (endsAt > range.from && !rule.skipped.includes(on)) found.push({ on, startsAt, endsAt });
  }
  return found;
}

const FOREVER = new Date("9999-01-01T00:00:00Z");

/** When an event's last date ends, or the year 9999 for one that keeps going. Null when no date is left. */
export function lastEnd(rule: EventRule): Date | null {
  if (rule.repeat && !rule.repeatUntil) return FOREVER;
  return occurrences(rule, { from: new Date(0), to: rule.repeat ? new Date(`${addDays(rule.repeatUntil!, 2)}T00:00:00Z`) : FOREVER }).at(-1)?.endsAt ?? null;
}

/** Whether a repeating event happens on `on`. */
export function happensOn(rule: EventRule, on: string): boolean {
  const first = instantToZoned(rule.startsAt, rule.timeZone).date;
  return Boolean(rule.repeat) && on >= first && (!rule.repeatUntil || on <= rule.repeatUntil) && !rule.skipped.includes(on) && dateAt(rule.repeat!, first, indexOf(rule.repeat!, first, on)) === on;
}

/**
 * A repeating event's new rule when the date `on` of it becomes `to`, for all its dates or only
 * those from `on`: they all move as that one did, and its zone stays, so clock changes fall where
 * they did. Dates taken out stay out while it repeats the same way.
 */
export function moveRule(rule: EventRule, on: string, to: Pick<EventInput, "startsAt" | "endsAt" | "repeat" | "repeatUntil" | "allDay">, scope: "later" | "all"): EventRule {
  const first = instantToZoned(rule.startsAt, rule.timeZone).date;
  const moved = instantToZoned(to.startsAt, rule.timeZone);
  const start = scope === "all" && to.repeat ? addDays(first, dayNumber(moved.date) - dayNumber(on)) : moved.date;
  const startsAt = instantOn(start, moved.time, rule.timeZone);
  const from = scope === "all" ? 0 : indexOf(rule.repeat!, first, on);
  return {
    startsAt,
    endsAt: to.allDay ? instantOn(addDays(start, daysLong({ ...to, timeZone: rule.timeZone })), "00:00", rule.timeZone) : new Date(startsAt.getTime() + to.endsAt.getTime() - to.startsAt.getTime()),
    timeZone: rule.timeZone,
    allDay: Boolean(to.allDay),
    repeat: to.repeat,
    repeatUntil: to.repeat ? to.repeatUntil : null,
    skipped: to.repeat && to.repeat === rule.repeat
      ? rule.skipped.map((day) => indexOf(rule.repeat!, first, day) - from).filter((k) => k >= 0).map((k) => dateAt(to.repeat!, start, k))
      : [],
  };
}

/** How an event repeats, in words, from a date it happens on. */
export function repeatLabel(repeat: Repeat, date: string): string {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(new Date(`${date}T12:00:00Z`));
  if (repeat === "daily") return "Every day";
  if (repeat === "weekly") return `Every week on ${weekday}`;
  if (repeat === "biweekly") return `Every 2 weeks on ${weekday}`;
  const week = weekOfMonth(date);
  return `Every month on the ${week === -1 ? "last" : ["first", "second", "third", "fourth"][week - 1]} ${weekday}`;
}

/** How an event starting on `date` repeats, as Google writes it (RFC 5545). */
export function ruleCore(repeat: Repeat, date: string): string {
  const week = `${weekOfMonth(date)}${["SU", "MO", "TU", "WE", "TH", "FR", "SA"][(dayNumber(date) + 4) % 7]}`;
  const how = { daily: "FREQ=DAILY", weekly: "FREQ=WEEKLY", biweekly: "FREQ=WEEKLY;INTERVAL=2", monthly: `FREQ=MONTHLY;BYDAY=${week}` }[repeat];
  return how;
}

/** The rule as Google takes it, with the dates taken out, except those `apart`, which Google holds as changed dates. */
function googleRecurrence(rule: EventRule, apart: readonly string[]): string[] {
  const { date, time } = instantToZoned(rule.startsAt, rule.timeZone);
  const compact = (text: string) => text.replace(/[-:]/g, "");
  const until = !rule.repeatUntil ? "" : rule.allDay ? `;UNTIL=${compact(rule.repeatUntil)}` : `;UNTIL=${compact(instantOn(rule.repeatUntil, time > "23:00" ? time : "23:00", rule.timeZone).toISOString()).slice(0, 15)}Z`;
  const out = rule.skipped.filter((day) => !apart.includes(day)).sort();
  const skipped = rule.allDay ? `EXDATE;VALUE=DATE:${out.map(compact).join(",")}` : `EXDATE;TZID=${rule.timeZone}:${out.map((day) => `${compact(day)}T${compact(time)}00`).join(",")}`;
  return [`RRULE:${ruleCore(rule.repeat!, date)}${until}`, ...(out.length ? [skipped] : [])];
}

/** An entry's name among everything someone has on: a repeating event's dates differ. */
export const eventKey = (event: { id: string; on: string }) => `${event.id}:${event.on}`;

export type Commitment = { key: string; title: string; startsAt: Date; endsAt: Date };

/** What else someone is booked for at the same time. One that ends as the other starts doesn't count. */
export const clashesWith = (entry: { key: string; startsAt: Date; endsAt: Date }, booked: readonly Commitment[]): string[] =>
  booked.filter((other) => other.key !== entry.key && overlaps(entry, other)).map((other) => other.title);

/** Google event ids allow only 0-9 and a-v, which a uuid's hex digits are. */
export const adminEventGoogleId = (eventId: string) => eventId.replaceAll("-", "").toLowerCase();

/** The page an event opens on in the console. */
export const adminEventPath = (event: { id: string; on: string; startsAt: Date | string; allDay?: boolean }, zone = "UTC") =>
  `/admin/schedule?view=day&date=${event.allDay ? event.on : dayKey(new Date(event.startsAt), zone)}&event=${event.id}&on=${event.on}`;

/**
 * The event as the Limicon Admin Google calendar holds it: one event, with every guest, who can see
 * each other. Guests answer in their own calendars, and can't change it. A repeating one is a single
 * Google event too, so its guests get one invitation. `googleId` is for one made on Google, and
 * `apart` the dates changed there on their own, which Google keeps with the event.
 */
export function googleAdminEvent(event: AdminEvent & EventRule, guests: string[], appUrl: string, { googleId, apart = [] }: { googleId?: string; apart?: readonly string[] } = {}): GoogleEvent {
  // Clock times in its zone, which is what Google repeats.
  const local = (at: Date) => {
    const { date, time } = instantToZoned(at, event.timeZone);
    return event.allDay ? { date } : { dateTime: `${date}T${time}:00`, timeZone: event.timeZone };
  };
  const location = event.place || event.meetingLink;
  const url = `${appUrl.replace(/\/$/, "")}${adminEventPath(event, event.timeZone)}`;
  return {
    id: googleId ?? adminEventGoogleId(event.id),
    summary: event.title,
    description: [event.meetingLink ? `Join: ${event.meetingLink}` : null, event.description].filter(Boolean).join("\n\n"),
    ...(location ? { location } : {}),
    start: local(event.startsAt),
    end: local(event.endsAt),
    ...(event.repeat ? { recurrence: googleRecurrence(event, apart) } : {}),
    source: { title: "Limicon Admin", url },
    attendees: guests.map((email) => ({ email })),
    guestsCanSeeOtherGuests: true,
    guestsCanInviteOthers: false,
    guestsCanModify: false,
    visibility: "private",
  };
}
