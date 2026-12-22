/**
 * An admin's own Google calendar beside the team's (docs/feature-admin-console.md → Calendar). They
 * choose what it may read and allow that through Google's consent page. Their events are read when they open the
 * page, shown to them alone, and never stored; only the refresh token is, encrypted.
 */
import { adminEventGoogleId } from "./admin-events";
import type { Db } from "./db.server";

export type PersonalCalendarConfig = { clientId: string; clientSecret: string };

/** The client's settings from the Worker's environment, or null until both are set. */
export function personalCalendarConfig(env: Record<string, unknown>): PersonalCalendarConfig | null {
  const read = (name: string) => (typeof env[name] === "string" ? (env[name] as string).trim() : "");
  const config = { clientId: read("GOOGLE_PERSONAL_CALENDAR_CLIENT_ID"), clientSecret: read("GOOGLE_PERSONAL_CALENDAR_CLIENT_SECRET") };
  return config.clientId && config.clientSecret ? config : null;
}

/**
 * What someone lets the app read, and the permission it asks Google for. Neither can change anything.
 * With `busy`, Google gives only the times they're taken on their main calendar, never what for.
 */
const SCOPES = {
  busy: "https://www.googleapis.com/auth/calendar.freebusy",
  full: "https://www.googleapis.com/auth/calendar.readonly",
} as const;
export type CalendarAccess = keyof typeof SCOPES;

/** The choice a form or Google's answer carries: the smaller one unless it clearly says full. */
export const readAccess = (value: unknown): CalendarAccess => (value === "full" ? "full" : "busy");

export const GOOGLE_STATE_COOKIE = "admin_calendar_state";
const redirectUri = (appUrl: string) => `${appUrl.replace(/\/$/, "")}/admin/schedule/google`;

/** Google's consent page, which answers at /admin/schedule/google. */
export function consentUrl(config: PersonalCalendarConfig, appUrl: string, state: string, access: CalendarAccess): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(appUrl),
    response_type: "code",
    scope: SCOPES[access],
    access_type: "offline",
    // Google gives a refresh token only when it asks.
    prompt: "consent",
    state,
  })}`;
}

/** The key tokens are encrypted with, from the client's secret. Replacing that secret means everyone connects again. */
async function sealingKey(config: PersonalCalendarConfig) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`personal-calendar:${config.clientSecret}`));
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Encrypts a token for one person's row, so a row copied to someone else's doesn't open. */
export async function seal(config: PersonalCalendarConfig, profileId: string, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(profileId) }, await sealingKey(config), new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(sealed)));
}

export async function unseal(config: PersonalCalendarConfig, profileId: string, sealed: string): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
    const open = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(profileId) }, await sealingKey(config), bytes.slice(12));
    return new TextDecoder().decode(open);
  } catch {
    return null;
  }
}

async function tokens(config: PersonalCalendarConfig, body: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string; scope?: string; error?: string }> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...body }),
  });
  return (await response.json().catch(() => ({ error: String(response.status) }))) as { error?: string };
}

/** Finishes connecting with the code Google sent back. False when Google gave no lasting access of the kind asked for. */
export async function connectCalendar(db: Db, config: PersonalCalendarConfig, appUrl: string, profileId: string, code: string, access: CalendarAccess): Promise<boolean> {
  const got = await tokens(config, { grant_type: "authorization_code", code, redirect_uri: redirectUri(appUrl) });
  // People can untick the calendar on Google's page and still continue.
  if (!got.refresh_token || !got.scope?.split(" ").includes(SCOPES[access])) return false;
  await db`
    insert into public.personal_calendars (profile_id, token_sealed, access) values (${profileId}, ${await seal(config, profileId, got.refresh_token)}, ${access})
    on conflict (profile_id) do update set token_sealed = excluded.token_sealed, access = excluded.access, connected_at = now(), broken = false
  `;
  return true;
}

/** Whether someone's calendar is connected and still answers, and what they let the app read. */
export async function calendarConnection(db: Db, profileId: string): Promise<{ status: "none" | "connected" | "broken"; access: CalendarAccess }> {
  const [row] = await db<{ broken: boolean; access: CalendarAccess }[]>`select broken, access from public.personal_calendars where profile_id = ${profileId}`;
  return row ? { status: row.broken ? "broken" : "connected", access: row.access } : { status: "none", access: "busy" };
}

/** Forgets someone's calendar, and gives up the access at Google too. */
export async function disconnectCalendar(db: Db, config: PersonalCalendarConfig | null, profileId: string): Promise<void> {
  const [row] = await db<{ sealed: string }[]>`delete from public.personal_calendars where profile_id = ${profileId} returning token_sealed as sealed`;
  const token = row && config ? await unseal(config, profileId, row.sealed) : null;
  // The row is gone whatever Google answers, so the app can't use the access again.
  if (token) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token }) }).catch(() => null);
}

/** Something on the viewer's own calendar: at a time, or on whole days, `last` included. */
export type OwnItem = { id: string; title: string; href: string | null; startsAt: string; endsAt: string; allDay: false } | { id: string; title: string; href: string | null; first: string; last: string; allDay: true };

type GoogleItem = { id: string; iCalUID?: string; status?: string; summary?: string; htmlLink?: string; transparency?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string }; attendees?: { self?: boolean; responseStatus?: string }[] };

/** Google's events as the page shows them, without what they turned down or the team's own events, which the page already has. */
export function ownItems(items: GoogleItem[], teamEvents: ReadonlySet<string>): OwnItem[] {
  return items.flatMap((item): OwnItem[] => {
    if (item.status === "cancelled" || item.attendees?.some((a) => a.self && a.responseStatus === "declined")) return [];
    if (teamEvents.has(item.id.split("_")[0]!) || teamEvents.has((item.iCalUID ?? "").split("@")[0]!)) return [];
    const common = { id: item.id, title: item.summary?.trim() || "Busy", href: item.htmlLink?.startsWith("https://www.google.com/calendar/") || item.htmlLink?.startsWith("https://calendar.google.com/") ? item.htmlLink : null };
    if (item.start?.dateTime && item.end?.dateTime) return [{ ...common, startsAt: item.start.dateTime, endsAt: item.end.dateTime, allDay: false }];
    if (item.start?.date && item.end?.date) {
      // Google's end date is the day after the last.
      const last = new Date(Date.parse(item.end.date) - 86_400_000).toISOString().slice(0, 10);
      return [{ ...common, first: item.start.date, last: last < item.start.date ? item.start.date : last, allDay: true }];
    }
    return [];
  });
}

type FreeBusy = { calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }> };

/** The times someone is taken, as blocks with no name. Google joins ones that touch, so each start is one of a kind. */
export const busyItems = (busy: { start: string; end: string }[]): OwnItem[] =>
  busy.map(({ start, end }) => ({ id: `busy-${start}`, title: "Busy", href: null, startsAt: start, endsAt: end, allDay: false }));

/** How many of someone's calendars are read in full: those ticked in their own Google Calendar, up to this many. */
const CALENDARS_MAX = 10;

/** What's on the viewer's own calendars in `range`, or why it can't be read. */
export async function readOwnCalendar(
  db: Db,
  config: PersonalCalendarConfig,
  profileId: string,
  range: { from: Date; to: Date },
): Promise<{ ok: true; items: OwnItem[] } | { ok: false; reason: "none" | "broken" | "unreachable" }> {
  const [row] = await db<{ sealed: string; broken: boolean; access: CalendarAccess }[]>`select token_sealed as sealed, broken, access from public.personal_calendars where profile_id = ${profileId}`;
  if (!row) return { ok: false, reason: "none" };
  const broken = async () => {
    await db`update public.personal_calendars set broken = true where profile_id = ${profileId}`;
    return { ok: false as const, reason: "broken" as const };
  };
  if (row.broken) return { ok: false, reason: "broken" };
  const refresh = await unseal(config, profileId, row.sealed);
  if (!refresh) return broken();
  try {
    const got = await tokens(config, { grant_type: "refresh_token", refresh_token: refresh });
    if (got.error === "invalid_grant") return broken();
    if (!got.access_token) return { ok: false, reason: "unreachable" };
    const read = async <T>(path: string, ask?: unknown): Promise<T> => {
      const headers = { Authorization: `Bearer ${got.access_token}`, ...(ask ? { "Content-Type": "application/json" } : {}) };
      const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, { headers, ...(ask ? { method: "POST", body: JSON.stringify(ask) } : {}) });
      if (!response.ok) throw new Error(`Google Calendar answered ${response.status}`);
      return response.json() as Promise<T>;
    };
    if (row.access === "busy") {
      // Without permission to list their calendars, only the main one has a name to ask by.
      const answer = await read<FreeBusy>("/freeBusy", { timeMin: range.from.toISOString(), timeMax: range.to.toISOString(), items: [{ id: "primary" }] });
      const main = Object.values(answer.calendars ?? {})[0];
      return main && !main.errors?.length ? { ok: true, items: busyItems(main.busy ?? []) } : { ok: false, reason: "unreachable" };
    }
    const list = await read<{ items?: { id: string; selected?: boolean; primary?: boolean }[] }>("/users/me/calendarList?minAccessRole=reader&maxResults=250&fields=items(id,selected,primary)");
    const shown = (list.items ?? []).filter((c) => c.selected || c.primary).sort((a, b) => Number(b.primary ?? false) - Number(a.primary ?? false)).slice(0, CALENDARS_MAX);
    const query = new URLSearchParams({
      timeMin: range.from.toISOString(), timeMax: range.to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "500",
      fields: "items(id,iCalUID,status,summary,htmlLink,start,end,attendees(self,responseStatus))",
    });
    const [team, results] = await Promise.all([
      db<{ id: string; googleId: string | null }[]>`select e.id, s.google_id as "googleId" from public.admin_events e left join public.admin_event_sent s on s.event_id = e.id where e.starts_at < ${range.to} and (e.ends_at > ${range.from} or e.repeats is not null)`,
      // One calendar that can't be read, such as a subscription that's gone, leaves the others.
      Promise.allSettled(shown.map((c) => read<{ items?: GoogleItem[] }>(`/calendars/${encodeURIComponent(c.id)}/events?${query}`))),
    ]);
    if (results.length && results.every((r) => r.status === "rejected")) return { ok: false, reason: "unreachable" };
    const items = ownItems(results.flatMap((r) => (r.status === "fulfilled" ? (r.value.items ?? []) : [])), new Set(team.map((t) => t.googleId?.split("_")[0] ?? adminEventGoogleId(t.id))));
    // The same event on two of their calendars shows once.
    return { ok: true, items: [...new Map(items.map((i) => [i.id, i])).values()] };
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}
