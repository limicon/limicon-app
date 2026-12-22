/**
 * Reads what's been added, changed or deleted on the Limicon Admin Google calendar into the app
 * (docs/feature-calendaring.md → The Organizing Team's events). Google lists what has changed since
 * the last read. An event the app changed later than Google did keeps the app's version, which the
 * sync then sends. Nothing read here is sent back.
 */
import { adminEventGoogleId, googleAdminEvent, lastEnd, occurrences, type EventRule } from "./admin-events";
import { attendeeEmails, instanceDay, masterOf, readGoogleEvent, readRecurrence, snapshotOf, type GoogleItem, type ReadEvent, type Snapshot } from "./admin-event-google";
import { getAdminEvent, invited, ruleColumns, type StoredEvent } from "./admin-events.server";
import { ADMIN_ROLE } from "./admin-roles";
import type { Db } from "./db.server";
import { contentHash } from "./google-calendar";
import { eventsPath, google, GoogleError, type GoogleCalendarConfig } from "./google-calendar.server";

const DAY = 86_400_000;
/** How far ahead a series the app can't hold is kept as events of their own. My Schedule looks as far. */
const SERIES_DAYS = 90;
/** Reads that fail in part are tried again this many times before moving on without what failed. */
const TRIES = 5;

type Page = { items?: GoogleItem[]; nextPageToken?: string; nextSyncToken?: string; timeZone?: string };
type Read = { sql: Db; config: GoogleCalendarConfig; calendarId: string; zone: string; /** Series the app keeps date by date. */ series: Set<string>; /** Those to look up again. */ touched: Set<string> };
type Sent = { eventId: string; guests: string; snapshot: string | null };

/** Everything that has changed since `token`, deletions included, or the whole calendar without one. */
async function listChanges(config: GoogleCalendarConfig, calendarId: string, token: string | null) {
  const items: GoogleItem[] = [];
  let zone = "America/Toronto";
  for (let page: string | undefined, i = 0; i < 40; i++) {
    const query = new URLSearchParams({ maxResults: "250", showDeleted: "true", ...(token ? { syncToken: token } : {}), ...(page ? { pageToken: page } : {}) });
    const got = (await google(config, "GET", `${eventsPath(calendarId)}?${query}`)) as Page;
    items.push(...(got.items ?? []));
    zone = got.timeZone ?? zone;
    if (got.nextSyncToken) return { items, zone, token: got.nextSyncToken };
    page = got.nextPageToken;
    if (!page) break;
  }
  throw new Error("Google Calendar's list of changes had no end");
}

const instances = async ({ config, calendarId }: Read, googleId: string, query: Record<string, string>) =>
  ((await google(config, "GET", `${eventsPath(calendarId, googleId)}/instances?${new URLSearchParams({ maxResults: "500", ...query })}`)) as Page).items ?? [];

const GOOGLE_ID = `coalesce(s.google_id, replace(s.event_id::text, '-', ''))`;

async function findSent(sql: Db, googleId: string): Promise<Sent | null> {
  const [sent] = await sql<Sent[]>`select s.event_id as "eventId", s.guests, s.snapshot from public.admin_event_sent s where ${sql.unsafe(GOOGLE_ID)} = ${googleId}`;
  return sent ?? null;
}

/** The rows for single dates of a repeating event on Google. */
const apartFrom = (sql: Db, master: string) =>
  sql<{ eventId: string; googleId: string }[]>`
    select s.event_id as "eventId", s.google_id as "googleId" from public.admin_event_sent s
    where starts_with(s.google_id, ${`${master}_`})
  `.then((rows) => rows.filter((r) => masterOf(r.googleId) === master));

/** Takes events out of the app that are already gone from Google, so nothing is sent. */
async function forget(sql: Db, ids: string[]) {
  if (!ids.length) return;
  await sql`delete from public.admin_events where id = any (${ids}::uuid[])`;
  await sql`delete from public.admin_event_sent where event_id = any (${ids}::uuid[])`;
  await sql`delete from public.admin_event_sync where event_id = any (${ids}::uuid[])`;
}

/** Adds and removes the guests Google's list gained or lost since it was last known, leaving groups whole unless one of their people was taken off. */
async function changeGuests(sql: Db, eventId: string, before: string[], now: string[]) {
  const added = now.filter((e) => !before.includes(e));
  const removed = before.filter((e) => !now.includes(e));
  if (removed.length) {
    // A group someone was taken out of becomes the rest of its people.
    const split = await sql<{ id: string; emails: string[] }[]>`
      select g.group_id as id, array_agg(p.email) as emails
      from public.admin_event_guests g
      cross join lateral (
        select x.email from (${invited(sql, sql`select ${eventId}::uuid`)}) x
        where not exists (
          select 1 from public.admin_event_guests o left join auth.users u on u.id = o.profile_id
          where o.event_id = ${eventId} and o.group_id is null and coalesce(o.email, lower(u.email)) = x.email
        )
      ) p
      where g.event_id = ${eventId} and g.group_id is not null
      group by g.group_id having array_agg(p.email) && ${removed}::text[]
    `;
    if (split.length) {
      await sql`delete from public.admin_event_guests where event_id = ${eventId} and group_id = any (${split.map((g) => g.id)}::uuid[])`;
      added.push(...split.flatMap((g) => g.emails).filter((e) => now.includes(e)));
    }
    await sql`
      delete from public.admin_event_guests g where g.event_id = ${eventId} and g.group_id is null
        and coalesce(g.email, (select lower(u.email) from auth.users u where u.id = g.profile_id)) = any (${removed}::text[])
    `;
  }
  for (const email of new Set(added)) {
    const [admin] = await sql<{ id: string }[]>`
      select u.id from auth.users u join public.profiles p on p.id = u.id and p.deactivated_at is null
      where lower(u.email) = ${email} and exists (select 1 from public.admin_permissions a where a.profile_id = u.id and a.permission = ${ADMIN_ROLE}) limit 1
    `;
    await sql`insert into public.admin_event_guests (event_id, profile_id, email) values (${eventId}, ${admin?.id ?? null}, ${admin ? null : email}) on conflict do nothing`;
  }
}

/** Notes that the app and Google now say the same, so nothing is sent until one of them changes. */
async function noteSame(read: Read, eventId: string, item: GoogleItem) {
  const { sql, config } = read;
  const event = await getAdminEvent(sql, eventId);
  if (!event) return;
  const guests = attendeeEmails(item);
  const apart = (await apartFrom(sql, item.id)).flatMap((r) => instanceDay({ id: r.googleId }, event.timeZone) ?? []);
  const hash = await contentHash(googleAdminEvent(event, guests, config.appUrl, { googleId: item.id, apart }));
  const googleId = item.id === adminEventGoogleId(eventId) ? null : item.id;
  await sql`
    insert into public.admin_event_sent (event_id, content_hash, guests, ends_at, google_id, snapshot)
    values (${eventId}, ${hash}, ${guests.join(",")}, ${lastEnd(event) ?? event.endsAt}, ${googleId}, ${JSON.stringify(snapshotOf(item, event.timeZone))})
    on conflict (event_id) do update set content_hash = excluded.content_hash, guests = excluded.guests, ends_at = excluded.ends_at, snapshot = excluded.snapshot, synced_at = now()
  `;
}

const updatedAt = (item: GoogleItem) => (item.updated && !Number.isNaN(Date.parse(item.updated)) ? new Date(item.updated) : new Date());

const columns = (event: ReadEvent, rule: EventRule) => {
  const { skipped, ...when } = ruleColumns(rule);
  return { skipped, values: { title: event.title, meeting_link: event.meetingLink, place: event.place, description: event.description, ...when } };
};

/** Adds an event made on Google. */
async function create(read: Read, item: GoogleItem, event: ReadEvent, rule: EventRule) {
  if (!lastEnd(rule)) return;
  const { sql } = read;
  const { skipped, values } = columns(event, rule);
  const creator = item.creator?.email?.toLowerCase() ?? "";
  const [row] = await sql<{ id: string }[]>`
    insert into public.admin_events ${sql({ ...values, updated_at: updatedAt(item) })} returning id
  `;
  await sql`
    update public.admin_events set skipped = ${skipped}::date[], created_by = (
      select u.id from auth.users u where lower(u.email) = ${creator} and exists (select 1 from public.admin_permissions a where a.profile_id = u.id) limit 1
    ) where id = ${row!.id}
  `;
  await changeGuests(sql, row!.id, [], attendeeEmails(item));
  await noteSame(read, row!.id, item);
}

/** Whether the app changed an event after Google did. Holds the event, so it can't change meanwhile. */
async function appIsNewer(sql: Db, eventId: string, item: GoogleItem): Promise<boolean> {
  const [row] = await sql<{ newer: boolean }[]>`select updated_at >= ${updatedAt(item)} as newer from public.admin_events where id = ${eventId} for update`;
  return row?.newer ?? true;
}

/** Follows a change made on Google to an event the app has. */
async function change(read: Read, item: GoogleItem, sent: Sent | null, event: StoredEvent) {
  const { sql, config } = read;
  const before = sent ? sent.guests.split(",").filter(Boolean) : [];
  const now = attendeeEmails(item);
  const snapshot = snapshotOf(item, event.timeZone);
  // Sent before snapshots were kept: what the app holds is what it sent.
  const known: Snapshot = sent?.snapshot ? (JSON.parse(sent.snapshot) as Snapshot) : snapshotOf(googleAdminEvent(event, before, config.appUrl), event.timeZone);
  const parts = (["title", "where", "when", "recurrence"] as const).filter((part) => known[part] !== snapshot[part]);
  if (!parts.length && before.join() === now.join()) return;
  if (await appIsNewer(sql, event.id, item)) return;
  const next = readGoogleEvent(item, event.timeZone);
  if (!next) return;

  const moved = parts.includes("when") || parts.includes("recurrence");
  let rule: EventRule = event;
  if (moved) {
    const repeats = readRecurrence(item.recurrence, next.startsAt, next.timeZone);
    if (!repeats) {
      const apart = await apartFrom(sql, item.id);
      await forget(sql, [event.id, ...apart.map((r) => r.eventId)]);
      await startSeries(read, item.id);
      return;
    }
    rule = { startsAt: next.startsAt, endsAt: next.endsAt, timeZone: next.timeZone, allDay: next.allDay, ...repeats };
    if (repeats.repeat) {
      // Dates removed or changed on their own aren't in the rule, and some come back when it changes.
      const today = new Date();
      const dates = await instances(read, item.id, { showDeleted: "true", timeMin: today.toISOString(), timeMax: new Date(today.getTime() + 365 * DAY).toISOString() });
      const listed = new Set(dates.map((d) => d.id));
      const apart = await apartFrom(sql, item.id);
      const gone: string[] = [];
      const days: string[] = [];
      for (const row of apart) {
        const day = instanceDay({ id: row.googleId }, next.timeZone);
        const ahead = day && day > today.toISOString().slice(0, 10) && Date.parse(day) < today.getTime() + 360 * DAY;
        if (ahead && !listed.has(row.googleId)) gone.push(row.eventId);
        else if (day) days.push(day);
      }
      await forget(sql, gone);
      const removed = dates.filter((d) => d.status === "cancelled").flatMap((d) => instanceDay(d, next.timeZone) ?? []);
      const past = event.skipped.filter((day) => Date.parse(day) < today.getTime() - DAY);
      rule.skipped = [...new Set([...repeats.skipped, ...removed, ...days, ...past])].sort();
    }
    if (!lastEnd(rule)) return forget(sql, [event.id]);
  }
  const { skipped, values } = columns(
    {
      ...next,
      title: parts.includes("title") ? next.title : event.title,
      // Kept as typed here when Google's is only the app's own.
      ...(parts.includes("where") ? {} : { meetingLink: event.meetingLink, place: event.place ?? null, description: event.description }),
    },
    rule,
  );
  await sql`update public.admin_events set ${sql(values)}, skipped = ${skipped}::date[], updated_at = ${updatedAt(item)} where id = ${event.id}`;
  await changeGuests(sql, event.id, before, now);
  await noteSame(read, event.id, item);
}

async function startSeries(read: Read, googleId: string) {
  await read.sql`insert into public.admin_google_series (google_id) values (${googleId}) on conflict do nothing`;
  read.series.add(googleId);
  read.touched.add(googleId);
}

async function endSeries(read: Read, googleId: string) {
  await forget(read.sql, (await apartFrom(read.sql, googleId)).map((r) => r.eventId));
  await read.sql`delete from public.admin_google_series where google_id = ${googleId}`;
  read.series.delete(googleId);
  read.touched.delete(googleId);
}

/** Follows one date of a repeating event being changed, removed or put back on Google. */
async function followDate(read: Read, item: GoogleItem, sent: Sent | null, own: StoredEvent | null) {
  const { sql } = read;
  const found = await findSent(sql, item.recurringEventId!);
  const master = found && (await getAdminEvent(sql, found.eventId));
  const day = master ? instanceDay(item, master.timeZone) : null;
  const setSkipped = (skipped: string[]) => sql`update public.admin_events set skipped = ${skipped}::date[] where id = ${master!.id}`;
  if (item.status === "cancelled") {
    if (own && !(await appIsNewer(sql, own.id, item))) await forget(sql, [own.id]);
    if (!master || !day || master.skipped.includes(day)) return;
    const skipped = [...master.skipped, day];
    if (lastEnd({ ...master, skipped })) await setSkipped(skipped);
    else await forget(sql, [master.id]);
    return;
  }
  if (own) return change(read, item, sent, own);
  if (!master || !day) return;
  const next = readGoogleEvent(item, master.timeZone);
  if (!next) return;
  // An answer to one date's invitation makes Google keep that date apart, though it says the same.
  const kept = occurrences({ ...master, skipped: master.skipped.filter((d) => d !== day) }, { from: new Date(Date.parse(day) - 2 * DAY), to: new Date(Date.parse(day) + 3 * DAY) }).find((o) => o.on === day);
  const same =
    kept && kept.startsAt.getTime() === next.startsAt.getTime() && kept.endsAt.getTime() === next.endsAt.getTime() && master.title === next.title &&
    master.meetingLink === next.meetingLink && (master.place ?? null) === next.place && (master.description ?? "").trim() === (next.description ?? "") &&
    found!.guests === attendeeEmails(item).join(",");
  if (same) {
    if (master.skipped.includes(day)) await setSkipped(master.skipped.filter((d) => d !== day));
    return;
  }
  // The app changed the whole event since, and Google hears of that next.
  const [waiting] = await sql`select 1 from public.admin_event_sync where event_id = ${master.id}`;
  if (waiting && (await appIsNewer(sql, master.id, item))) return;
  await create(read, item, next, { ...next, repeat: null, repeatUntil: null, skipped: [] });
  if (!master.skipped.includes(day)) await setSkipped([...master.skipped, day]);
}

async function follow(read: Read, item: GoogleItem) {
  const { sql, series } = read;
  if (item.recurringEventId && series.has(item.recurringEventId)) return void read.touched.add(item.recurringEventId);
  if (series.has(item.id)) {
    const at = item.status === "cancelled" ? null : readGoogleEvent(item, read.zone);
    if (at && !readRecurrence(item.recurrence, at.startsAt, at.timeZone)) return void read.touched.add(item.id);
    await endSeries(read, item.id);
  }
  const sent = await findSent(sql, item.id);
  // An event being sent for the first time is known by its own id.
  const [unsent] = sent ? [] : await sql<{ id: string }[]>`select id from public.admin_events where replace(id::text, '-', '') = ${item.id}`;
  const id = sent?.eventId ?? unsent?.id;
  const event = id ? await getAdminEvent(sql, id) : null;
  // Deleted in the app, and Google hears of it next.
  if (sent && !event) return;
  if (item.recurringEventId) return followDate(read, item, sent, event);
  if (item.status === "cancelled") {
    if (event && !(await appIsNewer(sql, event.id, item))) await forget(sql, [event.id, ...(await apartFrom(sql, item.id)).map((r) => r.eventId)]);
    return;
  }
  if (event) return change(read, item, sent, event);
  const next = readGoogleEvent(item, read.zone);
  if (!next) return;
  const repeats = readRecurrence(item.recurrence, next.startsAt, next.timeZone);
  if (!repeats) return startSeries(read, item.id);
  await create(read, item, next, { ...next, ...repeats });
}

/** Brings the dates ahead of a series the app can't hold in step, each as an event of its own. */
async function refreshSeries(read: Read, googleId: string) {
  const { sql } = read;
  const from = new Date(Date.now() - DAY);
  let dates: GoogleItem[] = [];
  try {
    dates = (await instances(read, googleId, { timeMin: from.toISOString(), timeMax: new Date(from.getTime() + SERIES_DAYS * DAY).toISOString() })).filter((d) => d.status !== "cancelled");
  } catch (error) {
    if (!(error instanceof GoogleError && (error.status === 404 || error.status === 410))) throw error;
  }
  const listed = new Set(dates.map((d) => d.id));
  const rows = await sql<{ id: string; googleId: string; gone: boolean }[]>`
    select s.event_id as id, s.google_id as "googleId", e.id is not null and e.starts_at > ${from} and q.event_id is null as gone
    from public.admin_event_sent s left join public.admin_events e on e.id = s.event_id left join public.admin_event_sync q on q.event_id = s.event_id
    where starts_with(s.google_id, ${`${googleId}_`})
  `;
  await sql.begin((tx) => forget(tx as unknown as Db, rows.filter((r) => r.gone && masterOf(r.googleId) === googleId && !listed.has(r.googleId)).map((r) => r.id)));
  for (const item of dates) {
    await sql.begin(async (t) => {
      const inside = { ...read, sql: t as unknown as Db };
      const sent = await findSent(inside.sql, item.id);
      const event = sent && (await getAdminEvent(inside.sql, sent.eventId));
      if (sent && !event) return;
      if (event) return change(inside, item, sent, event);
      const next = readGoogleEvent(item, read.zone);
      if (next) await create(inside, item, next, { ...next, repeat: null, repeatUntil: null, skipped: [] });
    });
  }
  await sql`update public.admin_google_series set refreshed_at = now() where google_id = ${googleId}`;
}

/**
 * Reads the calendar's changes since the last time, unless another run is at it. What fails is logged
 * and read again next time, a few times over. True when this was the calendar's first read.
 */
export async function readAdminCalendar(sql: Db, config: GoogleCalendarConfig, calendarId: string): Promise<boolean> {
  const [claim] = await sql<{ token: string | null; failures: number }[]>`
    update public.app_calendars set reading_until = now() + interval '3 minutes'
    where key = 'admin' and (reading_until is null or reading_until < now())
    returning sync_token as token, read_failures as failures
  `;
  if (!claim) return false;
  try {
    let changes: Awaited<ReturnType<typeof listChanges>>;
    try {
      changes = await listChanges(config, calendarId, claim.token);
    } catch (error) {
      // Google forgets where a read left off after a while.
      if (!(claim.token && error instanceof GoogleError && error.status === 410)) throw error;
      changes = await listChanges(config, calendarId, null);
    }
    const series = await sql<{ googleId: string; due: boolean }[]>`select google_id as "googleId", refreshed_at is null or refreshed_at < now() - interval '1 day' as due from public.admin_google_series`;
    const read: Read = { sql, config, calendarId, zone: changes.zone, series: new Set(series.map((s) => s.googleId)), touched: new Set(series.filter((s) => s.due).map((s) => s.googleId)) };
    let failed = false;
    const attempt = async (id: string, work: () => Promise<unknown>) => {
      try {
        await work();
      } catch (error) {
        failed = true;
        console.error(`Reading the admin calendar failed for ${id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    // A repeating event comes before its dates.
    for (const item of [...changes.items].sort((a, b) => Number(Boolean(a.recurringEventId)) - Number(Boolean(b.recurringEventId)))) {
      await attempt(item.id, () => sql.begin((tx) => follow({ ...read, sql: tx as unknown as Db }, item)));
    }
    for (const id of read.touched) await attempt(id, () => refreshSeries(read, id));
    const again = failed && claim.failures < TRIES;
    await sql`
      update public.app_calendars set reading_until = null, sync_token = ${again ? claim.token : changes.token}, read_failures = ${again ? claim.failures + 1 : 0} where key = 'admin'
    `;
    return !claim.token && !again;
  } catch (error) {
    await sql`update public.app_calendars set reading_until = null where key = 'admin'`;
    throw error;
  }
}
