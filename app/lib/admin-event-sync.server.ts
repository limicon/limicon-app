/**
 * Sends the Organizing Team's events to the Limicon Admin Google calendar, owned by team@limicon.org
 * (docs/feature-calendaring.md → The Organizing Team's events), so Google invites their guests and tells
 * them of changes. Works like the sessions' sync: from state, with a queue that retries.
 */
import { adminEventGoogleId, googleAdminEvent, lastEnd } from "./admin-events";
import { getAdminEvent, invited } from "./admin-events.server";
import type { Db } from "./db.server";
import { contentHash, type GoogleEvent } from "./google-calendar";
import { eventsPath, google, GoogleError, removeEvent, upsertEvent, type GoogleCalendarConfig } from "./google-calendar.server";

/** In the calendar's description, to know it by whatever it's renamed. */
const MARKER = "limicon-app:admin";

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
      description: `The Organizing Team's meetings. The Limicon app keeps it up to date: don't edit its events here, edit them in the admin console, under Schedule.\n\n(${MARKER})`,
      timeZone: "America/Toronto",
    })) as { id: string });
    await tx`insert into public.app_calendars (key, calendar_id) values ('admin', ${made.id})`;
    return made.id;
  }) as Promise<string>;
}

/** Keeps the answers guests have given: Google takes an event's guest list as a whole, replies included. */
async function withReplies(config: GoogleCalendarConfig, calendarId: string, event: GoogleEvent): Promise<GoogleEvent> {
  let replies: { email: string; responseStatus?: string }[] = [];
  try {
    replies = ((await google(config, "GET", eventsPath(calendarId, event.id))) as { attendees?: typeof replies }).attendees ?? [];
  } catch (error) {
    // Deleted on Google; sending it again brings it back.
    if (!(error instanceof GoogleError && (error.status === 404 || error.status === 410))) throw error;
  }
  const by = new Map(replies.map((r) => [r.email.toLowerCase(), r.responseStatus]));
  return { ...event, attendees: event.attendees?.map((a) => ({ ...a, ...(by.get(a.email) ? { responseStatus: by.get(a.email) as "accepted" } : {}) })) };
}

const guestsOf = (sql: Db, id: ReturnType<Db>) => sql`coalesce((select string_agg(email, ',' order by email) from (${invited(sql, sql`select ${id}`)}) people), '')`;

async function syncOne(sql: Db, config: GoogleCalendarConfig, id: string) {
  const [event, [sent], [people]] = await Promise.all([
    getAdminEvent(sql, id),
    sql<{ contentHash: string; endsAt: Date }[]>`select content_hash as "contentHash", ends_at as "endsAt" from public.admin_event_sent where event_id = ${id}`,
    sql<{ guests: string }[]>`select ${guestsOf(sql, sql`${id}::uuid`)} as guests`,
  ]);
  const now = new Date();
  if (!event) {
    if (!sent) return;
    // A cancellation is worth an email only while the event is ahead.
    await removeEvent(config, await adminCalendarId(sql, config), adminEventGoogleId(id), sent.endsAt > now ? "all" : "none");
    await sql`delete from public.admin_event_sent where event_id = ${id}`;
    return;
  }
  // Something already over is never sent for the first time, and emails no one when it changes.
  const ends = lastEnd(event) ?? event.endsAt;
  const over = ends <= now && (!sent || sent.endsAt <= now);
  if (over && !sent) return;
  const guests = people!.guests ? people!.guests.split(",") : [];
  const body = googleAdminEvent(event, guests, config.appUrl);
  const hash = await contentHash(body);
  if (sent?.contentHash !== hash) {
    const calendarId = await adminCalendarId(sql, config);
    await upsertEvent(config, calendarId, sent ? await withReplies(config, calendarId, body) : body, Boolean(sent), over ? "none" : "all");
  }
  await sql`
    insert into public.admin_event_sent (event_id, content_hash, guests, ends_at) values (${id}, ${hash}, ${people!.guests}, ${ends})
    on conflict (event_id) do update set content_hash = excluded.content_hash, guests = excluded.guests, ends_at = excluded.ends_at, synced_at = now()
  `;
}

/**
 * Sends queued events, up to `maxEvents`. First queues each event still ahead whose guests now come
 * to different people, as when someone joins a team or leaves it. Does nothing until the calendar
 * sync is set up.
 */
export async function runAdminEventSync(sql: Db, config: GoogleCalendarConfig | null, options: { maxEvents?: number } = {}) {
  if (!config) return;
  await sql`
    insert into public.admin_event_sync (event_id)
    select e.id from public.admin_events e join public.admin_event_sent s on s.event_id = e.id
    where s.ends_at > now() and s.guests <> ${guestsOf(sql, sql`e.id`)}
    on conflict (event_id) do nothing
  `;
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
