/**
 * The widgets on Members home. Limicon Updates always sits at the top and Help Shape Limicon under
 * it, both full width; members can't move or hide them. The rest are the member's to arrange or
 * hide, two columns read across (left, right, left, right). The network map is always last.
 */
export const WIDGET_KEYS = ["upcoming", "newSessions", "content", "mentions", "posts", "joined"] as const;
export type WidgetKey = (typeof WIDGET_KEYS)[number];

export const WIDGETS: Record<WidgetKey, { title: string; icon: WidgetIcon; color: string }> = {
  upcoming: { title: "Upcoming sessions", icon: "clock", color: "#1f9fb5" },
  newSessions: { title: "New sessions added", icon: "calendar", color: "#2a8a92" },
  content: { title: "New content", icon: "play", color: "#2d5f96" },
  mentions: { title: "Replies & mentions", icon: "at", color: "#a9452f" },
  posts: { title: "New posts", icon: "houses", color: "#c0623a" },
  joined: { title: "Who joined", icon: "people", color: "#2f5f7f" },
};

export type WidgetIcon = "clock" | "calendar" | "play" | "at" | "houses" | "people" | "scroll" | "feedback" | "globe";

/** The order a member starts with: everything, in Lauren's order. */
export const DEFAULT_WIDGETS: readonly WidgetKey[] = WIDGET_KEYS;

export const isWidgetKey = (value: unknown): value is WidgetKey => WIDGET_KEYS.includes(value as WidgetKey);

/** A member's saved widgets, keeping only known ones once each; the default when nothing's saved. */
export function widgetOrder(saved: readonly string[] | null | undefined): WidgetKey[] {
  if (!saved) return [...DEFAULT_WIDGETS];
  return [...new Set(saved.filter(isWidgetKey))];
}

/** The widgets a member has hidden, A to Z, for the "add a widget" list. */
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

/** Splits widgets into two columns read across: the first, third and so on left, the rest right. */
export function columns<T>(items: readonly T[]): [T[], T[]] {
  return [items.filter((_, i) => i % 2 === 0), items.filter((_, i) => i % 2 === 1)];
}

/** How long a gap between page loads starts a new visit, for "new since your last visit". */
export const VISIT_GAP_MINUTES = 60;

/** With no earlier visit, the widgets show the past week. */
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
  if (!since) return "New this past week";
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(since));
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  const days = daysBetween(dayOf(since, zone), dayOf(now, zone));
  const day = days === 0 ? (part === "night" ? "tonight" : `this ${part}`) : days === 1 ? (part === "night" ? "last night" : `yesterday ${part}`) : days < 7 ? `${weekday(since, zone)} ${part}` : date(since, zone);
  return `New since your last visit, ${day}`;
}
