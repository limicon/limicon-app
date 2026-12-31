/**
 * The boxes on Members home. Limicon Announcements is always first and the network map always last;
 * the ones between are the member's to reorder or hide. Each is the full width of the page, except that
 * `now` sits beside the announcements where there's room (app/components/members-sky.css).
 */
export const WIDGET_KEYS = ["since", "now", "shape", "harvest", "stitchfest"] as const;
export type WidgetKey = (typeof WIDGET_KEYS)[number];

export type WidgetIcon = "clock" | "calendar" | "people" | "scroll" | "feedback" | "globe" | "notes" | "stitch";

export const WIDGETS: Record<WidgetKey, { title: string; icon: WidgetIcon; color: string }> = {
  since: { title: "What has happened since I last checked?", icon: "clock", color: "#2f5f7f" },
  now: { title: "What’s happening at Limicon right now?", icon: "calendar", color: "#2a8a92" },
  shape: { title: "Help Shape Limicon", icon: "feedback", color: "#c06a3a" },
  harvest: { title: "Session Harvest", icon: "notes", color: "#a9452f" },
  stitchfest: { title: "Stitchfest", icon: "stitch", color: "#6d4b8f" },
};

/** The two boxes that stay put. */
export const ANNOUNCEMENTS = { title: "Limicon Announcements", icon: "scroll", color: "#c7862c" } as const;
export const NETWORK_MAP = { title: "Network map", icon: "globe", color: "#3d7a8a" } as const;

/** The order a member starts with: everything, in Lauren's order. */
export const DEFAULT_WIDGETS: readonly WidgetKey[] = WIDGET_KEYS;

export const isWidgetKey = (value: unknown): value is WidgetKey => WIDGET_KEYS.includes(value as WidgetKey);

/**
 * A member's saved boxes, keeping only known ones once each. The default when nothing's saved, or
 * when none of what's saved is a box now, so a member who arranged others still sees these. An empty
 * list is a member who hid them all.
 */
export function widgetOrder(saved: readonly string[] | null | undefined): WidgetKey[] {
  const known = [...new Set((saved ?? []).filter(isWidgetKey))];
  return known.length === 0 && saved?.length !== 0 ? [...DEFAULT_WIDGETS] : known;
}

/** The boxes a member has hidden, A to Z, for the list to add back from. */
export function hiddenWidgets(order: readonly WidgetKey[]): WidgetKey[] {
  return WIDGET_KEYS.filter((key) => !order.includes(key)).sort((a, b) => WIDGETS[a].title.localeCompare(WIDGETS[b].title));
}

/** Moves a widget `by` places, staying within the list. */
export function moveWidget(order: readonly WidgetKey[], key: WidgetKey, by: number): WidgetKey[] {
  const from = order.indexOf(key);
  if (from < 0) return [...order];
  const to = Math.max(0, Math.min(order.length - 1, from + by));
  const next = order.filter((k) => k !== key);
  next.splice(to, 0, key);
  return next;
}

/** How soon a session starts to count as happening now: people drop in with a free hour, such as a lunch break. */
export const STARTING_SOON_MINUTES = 60;

/** What someone with an hour free could catch: sessions under way or starting within the hour. */
export function happeningNow<T extends { startsAt: Date; endsAt: Date }>(sessions: readonly T[], now: number): T[] {
  return sessions.filter((session) =>
    new Date(session.endsAt).getTime() > now && new Date(session.startsAt).getTime() <= now + STARTING_SOON_MINUTES * 60_000);
}

/** "On now, until 3:00 PM", or "Starts at 2:10 PM" before then. */
export function onNowText(session: { startsAt: Date; endsAt: Date }, now: number, zone: string): string {
  return new Date(session.startsAt).getTime() > now
    ? `Starts at ${clock(new Date(session.startsAt), zone)}`
    : `On now, until ${clock(new Date(session.endsAt), zone)}`;
}

/** "Ada, Grace and 3 more", from the first few names and how many there are. */
export function namesText(names: readonly string[], total: number): string {
  const more = total - names.length;
  if (more > 0) return `${names.join(", ")} and ${more} more`;
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** How long a gap between page loads starts a new visit, for "new since your last visit". */
export const VISIT_GAP_MINUTES = 60;

/** With no earlier visit, the dashboard shows the past week. */
export const FIRST_VISIT_DAYS = 7;

const dayOf = (at: Date, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const clock = (at: Date, zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(at);
const weekday = (at: Date, zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(at);
const date = (at: Date, zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "long", day: "numeric" }).format(at);

/** When something happened, in the member's zone: "Just now", "10 min ago", "3 hours ago", "Yesterday", "Tuesday", "December 2". */
export function agoText(at: Date, now: Date, zone: string): string {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60e3);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const days = daysBetween(dayOf(at, zone), dayOf(now, zone));
  if (days === 0) return `${Math.floor(minutes / 60)} hour${minutes < 120 ? "" : "s"} ago`;
  if (days === 1) return "Yesterday";
  if (days < 7) return weekday(at, zone);
  return date(at, zone);
}

/** When something is coming up, in the member's zone: "Today at 3:00 PM", "Tomorrow at 9:30 AM", "Friday at 10:00 AM". */
export function startsText(at: Date, now: Date, zone: string): string {
  const days = daysBetween(dayOf(now, zone), dayOf(at, zone));
  const day = days <= 0 ? "Today" : days === 1 ? "Tomorrow" : days < 7 ? weekday(at, zone) : date(at, zone);
  return `${day} at ${clock(at, zone)}`;
}

/** "New since your last visit, Tuesday evening", or the past week on a first visit. */
export function sinceText(since: Date | null, now: Date, zone: string): string {
  return since ? `New since your last visit, ${visitText(since, now, zone)}` : "New this past week";
}

/** When an earlier visit was: "this morning", "yesterday evening", "Tuesday evening", "December 2". */
export function visitText(since: Date, now: Date, zone: string): string {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(since));
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  const days = daysBetween(dayOf(since, zone), dayOf(now, zone));
  return days === 0 ? (part === "night" ? "tonight" : `this ${part}`) : days === 1 ? (part === "night" ? "last night" : `yesterday ${part}`) : days < 7 ? `${weekday(since, zone)} ${part}` : date(since, zone);
}
