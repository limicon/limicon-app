/**
 * Keeps the Organizing Team's events and the Limicon Admin Google calendar, owned by team@limicon.org,
 * the same (docs/feature-calendaring.md → The Organizing Team's events). Sending works like the sessions'
 * sync, from state with a queue that retries, and Google invites the guests and tells them of
 * changes. admin-event-read.server.ts reads what's changed on Google.
 */
import { adminEventGoogleId, googleAdminEvent, lastEnd } from "./admin-events";
import { instanceDay, masterOf, snapshotOf, type GoogleItem } from "./admin-event-google";
import { readAdminCalendar } from "./admin-event-read.server";
import { getAdminEvent, invited } from "./admin-events.server";
import type { Db } from "./db.server";
import { contentHash, type GoogleEvent } from "./google-calendar";
import { eventsPath, google, GoogleError, removeEvent, upsertEvent, type GoogleCalendarConfig } from "./google-calendar.server";

/** In the calendar's description, to know it by whatever it's renamed. */
const MARKER = "limicon-app:admin";

const DESCRIPTION = `The Organizing Team's meetings, the same as in the Limicon admin console, under Calendar. Add or change them in either place: each shows in the other within a few minutes.\n\n(${MARKER})`;

/** The Limicon Admin calendar's id. Finds or makes the calendar the first time. */
async function adminCalendarId(sql: Db, config: GoogleCalendarConfig): Promise<string> {
  const saved = () => sql<{ id: string }[]>`select calendar_id as id from public.app_calendars where key = 'admin'`;
  const [known] = await saved();
  if (known) return known.id;
  return sql.begin(async (t) => {
    const tx = t as unknown as Db;
    // Two runs at once would make two calendars.
    await tx`select pg_advisory_xact_lock(hashtext('app_calendars:admin'))`;
    const [now] = await tx<{ id: string }[]>`select calendar_id as id from public.app_calendars where key = 'admin'`;
    if (now) return now.id;
    const list = (await google(config, "GET", "/users/me/calendarList?maxResults=250")) as { items?: { id: string; accessRole?: string; description?: string }[] };
    const found = list.items?.find((c) => c.accessRole === "owner" && c.description?.includes(MARKER));
    const made = found ?? ((await google(config, "POST", "/calendars", {
      summary: "Limicon Admin",
      description: DESCRIPTION,
      timeZone: "America/Toronto",
    })) as { id: string });
    await tx`insert into public.app_calendars (key, calendar_id) values ('admin', ${made.id})`;
    return made.id;
  }) as Promise<string>;
}

/** The event as Google has it now, or null once it's gone. */
async function onGoogle(config: GoogleCalendarConfig, calendarId: string, googleId: string): Promise<GoogleItem | null> {
  try {
    return (await google(config, "GET", eventsPath(calendarId, googleId))) as GoogleItem;
  } catch (error) {
    if (error instanceof GoogleError && (error.status === 404 || error.status === 410)) return null;
    throw error;
  }
}

/** Keeps what's set only on Google, since it takes an event as a whole: the answers guests have given, and its color and reminders. */
function withTheirs(event: GoogleEvent, theirs: GoogleItem | null): GoogleEvent {
  const replies = new Map((theirs?.attendees ?? []).map((a) => [a.email?.toLowerCase(), a.responseStatus]));
  const { colorId, reminders, transparency } = theirs ?? {};
  return {
    ...JSON.parse(JSON.stringify({ colorId, reminders, transparency })),
    ...event,
    attendees: event.attendees?.map((a) => ({ ...a, ...(replies.get(a.email) ? { responseStatus: replies.get(a.email) as "accepted" } : {}) })),
  };
}

const guestsOf = (sql: Db, id: ReturnType<Db>) => sql`coalesce((select string_agg(email, ',' order by email) from (${invited(sql, sql`select ${id}`)}) people), '')`;

async function syncOne(sql: Db, config: GoogleCalendarConfig, id: string) {
  const [event, [sent], [people]] = await Promise.all([
    getAdminEvent(sql, id),
    sql<{ contentHash: string; endsAt: Date; googleId: string | null }[]>`select content_hash as "contentHash", ends_at as "endsAt", google_id as "googleId" from public.admin_event_sent where event_id = ${id}`,
    sql<{ guests: string }[]>`select ${guestsOf(sql, sql`${id}::uuid`)} as guests`,
  ]);
  const now = new Date();
  let googleId = sent?.googleId ?? adminEventGoogleId(id);
  if (!event) {
    if (!sent) return;
    // A cancellation is worth an email only while the event is ahead.
    await removeEvent(config, await adminCalendarId(sql, config), googleId, sent.endsAt > now ? "all" : "none");
    await sql`delete from public.admin_event_sent where event_id = ${id}`;
    return;
  }
  // Something already over is never sent for the first time, and emails no one when it changes.
  const ends = lastEnd(event) ?? event.endsAt;
  const over = ends <= now && (!sent || sent.endsAt <= now);
  if (over && !sent) return;
  const guests = people!.guests ? people!.guests.split(",") : [];
  const dates = event.repeat ? await sql<{ googleId: string }[]>`select google_id as "googleId" from public.admin_event_sent where starts_with(google_id, ${`${googleId}_`})` : [];
  const apart = dates.filter((d) => masterOf(d.googleId) === googleId).flatMap((d) => instanceDay({ id: d.googleId }, event.timeZone) ?? []);
  let body = googleAdminEvent(event, guests, config.appUrl, { googleId, apart });
  let hash = await contentHash(body);
  let snapshot: string | null = null;
  if (sent?.contentHash !== hash) {
    const calendarId = await adminCalendarId(sql, config);
    let theirs = sent ? await onGoogle(config, calendarId, googleId) : null;
    let existed = Boolean(sent);
    // One date of a repeating event on Google can't repeat itself, or outlast it; it goes on as an event of its own.
    if (masterOf(googleId) && (event.repeat || !theirs)) {
      if (theirs) await removeEvent(config, calendarId, googleId, "none");
      googleId = adminEventGoogleId(id);
      body = googleAdminEvent(event, guests, config.appUrl);
      hash = await contentHash(body);
      [theirs, existed] = [null, false];
    }
    const held = await upsertEvent(config, calendarId, withTheirs(body, theirs), existed, over ? "none" : "all");
    snapshot = JSON.stringify(snapshotOf(held as GoogleItem, event.timeZone));
  }
  const kept = googleId === adminEventGoogleId(id) ? null : googleId;
  await sql`
    insert into public.admin_event_sent (event_id, content_hash, guests, ends_at, google_id, snapshot) values (${id}, ${hash}, ${people!.guests}, ${ends}, ${kept}, ${snapshot})
    on conflict (event_id) do update set content_hash = excluded.content_hash, guests = excluded.guests, ends_at = excluded.ends_at, google_id = excluded.google_id,
      snapshot = coalesce(excluded.snapshot, public.admin_event_sent.snapshot), synced_at = now()
  `;
}

/**
 * Sends queued events, up to `maxEvents`. First queues each event still ahead whose guests now come
 * to different people, as when someone joins a team or leaves it. Reads Google's changes before
 * sending, so the later change to an event is the one that stays, and with `read` even when there's
 * nothing to send. Does nothing until the calendar sync is set up.
 */
export async function runAdminEventSync(sql: Db, config: GoogleCalendarConfig | null, options: { maxEvents?: number; read?: boolean } = {}) {
  if (!config) return;
  await sql`
    insert into public.admin_event_sync (event_id)
    select e.id from public.admin_events e join public.admin_event_sent s on s.event_id = e.id
    where s.ends_at > now() and s.guests <> ${guestsOf(sql, sql`e.id`)}
    on conflict (event_id) do nothing
  `;
  const waiting = await sql`select 1 from public.admin_event_sync where claimed_until is null or claimed_until < now() limit 1`;
  if (!waiting.length && !options.read) return;
  try {
    const calendarId = await adminCalendarId(sql, config);
    if (await readAdminCalendar(sql, config, calendarId)) await google(config, "PATCH", `/calendars/${encodeURIComponent(calendarId)}`, { description: DESCRIPTION });
  } catch (error) {
    // Sending goes ahead: an event that can't be sent says why in its own row.
    console.error(`Reading the admin calendar failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (let i = 0; i < (options.maxEvents ?? 4); i++) {
    const [claimed] = await sql<{ id: string; queuedAt: string }[]>`
      update public.admin_event_sync q
      set claimed_until = now() + interval '5 minutes', attempts = q.attempts + 1
      where q.event_id = (
        select event_id from public.admin_event_sync
        where claimed_until is null or claimed_until < now()
        order by queued_at limit 1 for update skip locked
      )
      returning q.event_id as id, q.queued_at::text as "queuedAt"
    `;
    if (!claimed) return;
    try {
      await syncOne(sql, config, claimed.id);
      // Kept if it was queued again while this run worked on it.
      await sql`delete from public.admin_event_sync where event_id = ${claimed.id} and queued_at = ${claimed.queuedAt}::timestamptz`;
      await sql`update public.admin_event_sync set claimed_until = null, attempts = 0 where event_id = ${claimed.id}`;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Admin calendar sync failed for event ${claimed.id}: ${message}`);
      await sql`
        update public.admin_event_sync
        set claimed_until = now() + least(interval '1 hour', interval '1 minute' * power(2, least(attempts, 10) - 1)), last_error = ${message.slice(0, 1000)}
        where event_id = ${claimed.id}
      `;
      if (error instanceof GoogleError && (error.status === 401 || error.status === 403)) return;
    }
  }
}
