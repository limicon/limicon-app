/**
 * What people with a role can hear about from the console, by email or on their phone, and when: the rules behind their
 * own Settings page (docs/feature-admin-console.md → Settings), apart from the database.
 */
import type { Privilege } from "./admin-roles";
import type { RichNode } from "./rich-text";

export type AdminAlert = {
  key: string;
  group: "Tasks" | "Discussions" | "Inbox" | "Members" | "Tickets";
  label: string;
  help: string;
  /** The privileges that show what it's about, any one of them; empty for everyone with a role. */
  needs: readonly Privilege[];
};

export const ADMIN_ALERTS = [
  { key: "task_assigned", group: "Tasks", label: "Someone gives me a task", help: "", needs: [] },
  { key: "task_tagged", group: "Tasks", label: "Someone tags me or my team in a task's comment", help: "", needs: [] },
  { key: "task_comment", group: "Tasks", label: "Someone comments on a task I'm responsible for", help: "", needs: [] },
  { key: "task_completed", group: "Tasks", label: "Someone completes a task I added", help: "", needs: [] },
  { key: "task_due", group: "Tasks", label: "One of my tasks is due today", help: "At 9:00 in the morning.", needs: [] },
  { key: "discussion_tagged", group: "Discussions", label: "Someone tags me or @everyone", help: "Emails about Discussions wait five minutes, and aren't sent if you've read it by then.", needs: ["organizing"] },
  { key: "discussion_reply", group: "Discussions", label: "Someone comments on my post or replies to me", help: "", needs: ["organizing"] },
  { key: "discussion_any", group: "Discussions", label: "Anything is posted", help: "Every post and comment, except on posts you ignore.", needs: ["organizing"] },
  { key: "inbox_new", group: "Inbox", label: "A new email comes into my inbox", help: "Contact form messages and replies, on the subjects you watch and the emails you own.", needs: ["admin", "inbox"] },
  { key: "inbox_handed", group: "Inbox", label: "Someone assigns or forwards me an email", help: "", needs: ["admin", "inbox"] },
  { key: "incident_new", group: "Members", label: "A member files an incident report", help: "Never one that's hidden from you.", needs: ["admin"] },
  { key: "report_new", group: "Members", label: "A member reports a post or comment", help: "Never one of yours.", needs: ["admin"] },
  { key: "host_support", group: "Members", label: "A host reports tension or asks for support", help: "", needs: ["admin"] },
  { key: "ticket_sold", group: "Tickets", label: "Someone buys a ticket", help: "", needs: ["admin", "orders"] },
] as const satisfies readonly AdminAlert[];

export type AlertKey = (typeof ADMIN_ALERTS)[number]["key"];

/** What someone who hasn't chosen hears of on the devices they turned notifications on for. The column's default is the same. */
export const DEFAULT_PHONE_ALERTS: readonly AlertKey[] = ["discussion_tagged", "discussion_reply", "discussion_any"];

/** Whether someone with these privileges can be told about an alert. */
export function canHear(alert: AdminAlert, privileges: ReadonlySet<string>): boolean {
  return alert.needs.length === 0 || alert.needs.some((p) => privileges.has(p));
}

export function alertsFor(privileges: ReadonlySet<string>): AdminAlert[] {
  return ADMIN_ALERTS.filter((a) => canHear(a, privileges));
}

/** The most times a day someone can have their update emailed. */
export const UPDATE_TIMES_MAX = 10;
/** The time the first one starts on. */
export const FIRST_UPDATE_TIME = 9 * 60;

/** Minutes after midnight from a time box's "HH:MM", or null. */
export function parseTime(value: unknown): number | null {
  const match = typeof value === "string" ? /^(\d{2}):(\d{2})$/.exec(value) : null;
  if (!match) return null;
  const [h, m] = [Number(match[1]), Number(match[2])];
  return h < 24 && m < 60 ? h * 60 + m : null;
}

/** Minutes after midnight as a time box writes them. */
export function timeValue(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The time another update starts on: an hour after the last one, or the next hour not taken. */
export function nextTime(times: readonly number[]): number {
  let time = times.length ? (times[times.length - 1]! + 60) % 1440 : FIRST_UPDATE_TIME;
  while (times.includes(time)) time = (time + 60) % 1440;
  return time;
}

/** `alerts` are the ones by email, and `phone` those on their phone. */
export type AlertSettings = { scheduled: boolean; alerts: AlertKey[]; phone: AlertKey[]; times: number[] };
/** The form's settings; without `phone`, the saved ones stay. */
export type AlertSettingsEdit = Omit<AlertSettings, "phone"> & { phone?: AlertKey[] };

type FormLike = { get(name: string): unknown; getAll(name: string): unknown[] };

/**
 * The Settings form. The alerts are kept while updates are scheduled, so switching back brings them
 * back; those the viewer's roles don't cover are dropped. The phone's choices count only when the
 * form showed them.
 */
export function readAlertSettings(form: FormLike, privileges: ReadonlySet<string>): { ok: true; settings: AlertSettingsEdit } | { ok: false; error: string } {
  const covered = alertsFor(privileges).map((a) => a.key as AlertKey);
  const picked = (name: string) => {
    const ticked = new Set(form.getAll(name).map(String));
    return covered.filter((key) => ticked.has(key));
  };
  const alerts = picked("alert");
  const scheduled = form.get("delivery") === "scheduled";
  const typed = form.getAll("time").filter((t) => t !== "");
  const parsed = typed.map(parseTime);
  if (scheduled && parsed.includes(null)) return { ok: false, error: "Enter each time as hours and minutes." };
  const times = [...new Set(parsed.filter((t): t is number => t !== null))].sort((a, b) => a - b);
  if (scheduled && times.length === 0) return { ok: false, error: "Choose at least one time." };
  if (times.length > UPDATE_TIMES_MAX) return { ok: false, error: `Choose up to ${UPDATE_TIMES_MAX} times.` };
  return { ok: true, settings: { scheduled, alerts, times, ...(form.get("phoneShown") ? { phone: picked("phoneAlert") } : {}) } };
}

/** The most of each thing a scheduled update names; the rest are counted. */
export const UPDATE_ITEMS = 10;

/** One part of a scheduled update's section: what it's about (null when the section's heading says it), how many, the first few, and where to see them all. */
export type UpdatePart = { title: string | null; count: number; items: string[]; path: string };

/** A scheduled update's sections, in the order they're read: the most pressing first, so a long Ongoing never buries it. */
export const UPDATE_SECTIONS = ["Overdue", "Due Soon", "New", "Ongoing"] as const;
export type Update = Record<(typeof UPDATE_SECTIONS)[number], UpdatePart[]>;

const total = (parts: readonly UpdatePart[]) => parts.reduce((sum, part) => sum + part.count, 0);

/** "1 thing needs you", "4 things need you". */
export function needsYou(update: Update): string {
  const n = UPDATE_SECTIONS.reduce((sum, section) => sum + total(update[section]), 0);
  return n === 1 ? "1 thing needs you" : `${n} things need you`;
}

/** A scheduled update as rich text, to follow its wording. A section with nothing in it is left out. */
export function updateDoc(update: Update, origin: string): RichNode[] {
  const line = (text: string, href?: string): RichNode =>
    ({ type: "paragraph", content: [{ type: "text", text, ...(href ? { marks: [{ type: "link", attrs: { href } }] } : {}) }] }) as RichNode;
  const heading = (level: 2 | 3, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] }) as RichNode;
  const list = (parts: readonly UpdatePart[]) => parts.flatMap((part) => [
    ...(part.title ? [heading(3, `${part.title} (${part.count})`)] : []),
    ...(part.items.length
      ? [{ type: "bulletList", content: part.items.map((item) => ({ type: "listItem", content: [line(item)] })) } as RichNode]
      : []),
    ...(part.items.length && part.count > part.items.length ? [line(`and ${part.count - part.items.length} more`)] : []),
    line(`Open: ${origin}${part.path}`, `${origin}${part.path}`),
  ]);
  return UPDATE_SECTIONS.filter((section) => update[section].length).flatMap((section, i) => [
    ...(i ? [{ type: "horizontalRule" } as RichNode] : []),
    heading(2, `${section} (${total(update[section])})`),
    ...list(update[section]),
  ]);
}
