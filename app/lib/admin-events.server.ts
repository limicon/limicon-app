/**
 * The Organizing Team's calendar in the database (docs/feature-admin-console.md → Calendar). Callers
 * check the viewer is on the team (the `organizing` privilege). Every write queues the event for Google
 * (admin-event-sync.server.ts).
 */
import { eventKey, happensOn, inZone, lastEnd, moveRule, occurrences, type AdminEvent, type Commitment, type EventGuest, type EventInput, type EventRule, type GuestRef } from "./admin-events";
import { ADMIN_ROLE } from "./admin-roles";
import { addDays } from "./calendar";
import type { Db } from "./db.server";
import { dayKey } from "./format-time";
import { listGroups, peopleOf } from "./inbox-groups.server";

const NAME = `coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email, 'An admin')`;

/**
 * Everyone an event's guests come to, an address once: the admins named, each group's people as
 * they are now, and addresses typed in. An account is named when an address has one. Someone
 * who's no longer an admin, or is deactivated, drops out unless they're there by address or group.
 */
export const invited = (db: Db, events: ReturnType<Db>) => db`
  select distinct on (x.event_id, x.email) x.event_id, x.email, coalesce(x.profile_id, u.id) as profile_id
  from (
    select g.event_id, p.id as profile_id, lower(u.email) as email
    from public.admin_event_guests g join public.profiles p on p.id = g.profile_id and p.deactivated_at is null
    join auth.users u on u.id = p.id and u.email is not null
    where exists (select 1 from public.admin_permissions a where a.profile_id = p.id and a.permission = ${ADMIN_ROLE})
    union all
    select g.event_id, m.profile_id, m.email
    from public.admin_event_guests g join public.inbox_groups own on own.id = g.group_id and own.deleted_at is null
    join (${peopleOf(db, db`x.group_id in (select group_id from public.admin_event_guests where group_id is not null)`)}) m on m.group_id = g.group_id
    union all
    select event_id, null, email from public.admin_event_guests where email is not null
  ) x
  left join auth.users u on lower(u.email) = x.email
  left join public.profiles p on p.id = u.id
  where p.deactivated_at is null and x.event_id in (${events})
  order by x.event_id, x.email, x.profile_id nulls last
`;

const EVENT = `e.id, e.title, e.starts_at as "startsAt", e.ends_at as "endsAt", e.time_zone as "timeZone", e.all_day as "allDay", e.meeting_link as "meetingLink", e.place, e.description,
  e.repeats as repeat, e.repeats_until::text as "repeatUntil", array(select d::text from unnest(e.skipped) d) as skipped,
  (select ${NAME} from public.profiles p left join auth.users u on u.id = p.id where p.id = e.created_by) as "createdBy"`;

type Row = EventRule & { id: string; title: string; meetingLink: string | null; place: string | null; description: string | null; createdBy: string | null };
/** An event as it's stored, repeating or not, with its first date as `on`. */
export type StoredEvent = AdminEvent & EventRule;

async function withGuests(db: Db, rows: Row[]): Promise<StoredEvent[]> {
  if (!rows.length) return [];
  const [guests, groups] = await Promise.all([
    db<{ eventId: string; profileId: string | null; groupId: string | null; email: string | null; name: string }[]>`
      select g.event_id as "eventId", g.profile_id as "profileId", g.group_id as "groupId", g.email, ${db.unsafe(NAME)} as name
      from public.admin_event_guests g
      left join public.profiles p on p.id = g.profile_id left join auth.users u on u.id = p.id
      where g.event_id = any (${rows.map((r) => r.id)}::uuid[])
      order by name, g.email
    `,
    listGroups(db),
  ]);
  return rows.map((row) => ({
    ...row,
    on: dayKey(row.startsAt, row.timeZone),
    guests: guests.filter((g) => g.eventId === row.id).flatMap((g): EventGuest[] => {
      if (g.email) return [{ key: `email:${g.email}`, name: g.email, kind: "email" }];
      if (g.profileId) return [{ key: `person:${g.profileId}`, name: g.name, kind: "person" }];
      const group = groups.find((one) => one.id === g.groupId);
      return group ? [{ key: `group:${group.id}`, name: group.name, kind: "group", people: group.people }] : [];
    }).sort((a, b) => Number(b.kind === "group") - Number(a.kind === "group")),
  }));
}

/** The dates of each event in `range`, as the page shows them, soonest first. */
const inRange = (events: StoredEvent[], range: { from: Date; to: Date }): AdminEvent[] =>
  events
    .flatMap(({ skipped, ...event }) => occurrences({ ...event, skipped }, range).map((at) => ({ ...event, ...at })))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title));

/** Whether an event has a date that may touch `range`, as SQL; `occurrences` then says exactly. */
const mayTouch = (db: Db, range: { from: Date; to: Date }) => db`(
  e.starts_at < ${range.to} and (e.ends_at > ${range.from} or (e.repeats is not null and (e.repeats_until is null or e.repeats_until + 9 > ${range.from}::timestamptz)))
)`;

/** The events touching the time between `from` and `to`, each date of a repeating one apart. */
export async function listAdminEvents(db: Db, range: { from: Date; to: Date }): Promise<AdminEvent[]> {
  return inRange(await withGuests(db, await db<Row[]>`select ${db.unsafe(EVENT)} from public.admin_events e where ${mayTouch(db, range)}`), range);
}

export async function getAdminEvent(db: Db, id: string): Promise<StoredEvent | null> {
  return (await withGuests(db, await db<Row[]>`select ${db.unsafe(EVENT)} from public.admin_events e where e.id = ${id}`))[0] ?? null;
}

/** One date of an event, for an address that opens it. Without a date it happens on, a repeating one gives its first. */
export async function getAdminEventOn(db: Db, id: string, on: string | null): Promise<AdminEvent | null> {
  const event = await getAdminEvent(db, id);
  if (!event) return null;
  if (!event.repeat || !on || !happensOn(event, on)) return inRange([event], { from: event.startsAt, to: new Date(event.startsAt.getTime() + 400 * DAY) })[0] ?? null;
  return inRange([event], { from: new Date(Date.parse(on) - 2 * DAY), to: new Date(Date.parse(on) + 3 * DAY) }).find((e) => e.on === on) ?? null;
}

const DAY = 86_400_000;
/** How far My Schedule's list goes into a repeating event, either way: one with no end has no last date to stop at. */
const LIST_DAYS = 90;

/**
 * The events someone is invited to, in person, through a group or by address, for My Schedule: those
 * in `range`, or else the ones still to finish, soonest first, or with `past` the finished ones.
 */
export async function listMyAdminEvents(
  db: Db,
  profileId: string,
  filters: { range?: { from: Date; to: Date } | null; now: Date; past: boolean; keyword: string | null },
): Promise<AdminEvent[]> {
  const like = filters.keyword ? `%${filters.keyword.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const now = filters.now.getTime();
  const range = filters.range ?? (filters.past ? { from: new Date(0), to: filters.now } : { from: filters.now, to: new Date("9999-01-01T00:00:00Z") });
  const events = await withGuests(db, await db<Row[]>`
    with mine as (
      select e.id from public.admin_events e
      where ${mayTouch(db, range)} and (${like}::text is null or e.title ilike ${like} or e.description ilike ${like})
    ), people as (${invited(db, db`select id from mine`)})
    select ${db.unsafe(EVENT)} from public.admin_events e
    where e.id in (select event_id from people where profile_id = ${profileId})
  `);
  if (filters.range) return inRange(events, range);
  const near = filters.past ? { from: new Date(now - LIST_DAYS * DAY), to: filters.now } : { from: filters.now, to: new Date(now + LIST_DAYS * DAY) };
  const list = [...inRange(events.filter((e) => !e.repeat), range), ...inRange(events.filter((e) => e.repeat), near)]
    .filter((e) => !filters.past || e.endsAt <= filters.now)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return filters.past ? list.reverse() : list;
}

/**
 * What someone is booked for in `range`: published sessions they have a place at or host, on either
 * calendar, and with `meetings` the Organizing Team's events they're invited to. A waitlisted
 * session isn't booked yet, and an all-day event, such as a holiday, takes up no time.
 */
export async function listCommitments(db: Db, profileId: string, range: { from: Date; to: Date }, meetings: boolean): Promise<Commitment[]> {
  const [sessions, events] = await Promise.all([
    db<Commitment[]>`
      select s.id as key, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt" from public.sessions s
      where s.published and s.starts_at < ${range.to} and s.ends_at > ${range.from} and (
        exists (select 1 from public.session_rsvps r where r.session_id = s.id and r.profile_id = ${profileId} and r.status = 'registered')
        or exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${profileId})
      )
      order by s.starts_at, s.title
    `,
    meetings ? listMyAdminEvents(db, profileId, { range, now: range.from, past: false, keyword: null }) : [],
  ]);
  return [...sessions, ...events.filter((e) => !e.allDay).map((e) => ({ key: eventKey(e), title: e.title, startsAt: e.startsAt, endsAt: e.endsAt }))];
}

export type Shows = { limicon: boolean; liminal: boolean; own: boolean };

/** The calendars someone last left showing beside the team's. At first, only their own once it's connected. */
export async function getShows(db: Db, profileId: string): Promise<Shows> {
  const [row] = await db<Shows[]>`select limicon, liminal, own from public.admin_schedule_shows where profile_id = ${profileId}`;
  return row ?? { limicon: false, liminal: false, own: true };
}

export async function setShown(db: Db, profileId: string, calendar: keyof Shows, on: boolean): Promise<void> {
  await db`
    insert into public.admin_schedule_shows ${db({ profile_id: profileId, [calendar]: on })}
    on conflict (profile_id) do update set ${db({ [calendar]: on })}
  `;
}

export type OverlayItem = { id: string; title: string; startsAt: Date; endsAt: Date };

/** The published sessions on the Limicon or Liminal Calendar in `range`, to plan around. */
export async function listOverlay(db: Db, calendar: "limicon" | "liminal", range: { from: Date; to: Date }): Promise<OverlayItem[]> {
  return db<OverlayItem[]>`
    select s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt" from public.sessions s
    where s.published and s.starts_at < ${range.to} and s.ends_at > ${range.from}
      and ${calendar === "limicon" ? db`s.edition_id is not null` : db`s.year_round`}
    order by s.starts_at, s.title
  `;
}

/** Who can be picked as a guest: the groups, then the admins. */
export async function listGuestOptions(db: Db): Promise<EventGuest[]> {
  const [groups, people] = await Promise.all([
    listGroups(db),
    db<{ id: string; name: string }[]>`
      select p.id::text as id, ${db.unsafe(NAME)} as name
      from public.admin_permissions a join public.profiles p on p.id = a.profile_id left join auth.users u on u.id = p.id
      where a.permission = ${ADMIN_ROLE} and p.deactivated_at is null
      order by name
    `,
  ]);
  return [
    ...groups.map((g): EventGuest => ({ key: `group:${g.id}`, name: g.name, kind: "group", people: g.people })),
    ...people.map((p): EventGuest => ({ key: `person:${p.id}`, name: p.name, kind: "person" })),
  ];
}

export const queueAdminEvent = (db: Db, id: string) => db`
  insert into public.admin_event_sync (event_id) values (${id})
  on conflict (event_id) do update set queued_at = clock_timestamp(), attempts = 0, last_error = null
`;

const guestKey = (g: GuestRef) => ("email" in g ? `email:${g.email}` : "groupId" in g ? `group:${g.groupId}` : `person:${g.profileId}`);

/** Which dates of a repeating event a change is for: the one opened, it and those after it, or every one. */
export type Scope = "one" | "later" | "all";
export type Target = { id: string; on: string; scope: Scope };

/** The date a change is for, once it's clear the event still has it. A repeating event's first date and those after it are all of it. */
async function locate(db: Db, target: Target): Promise<{ event: StoredEvent; scope: Scope | "single" } | null> {
  const event = await getAdminEvent(db, target.id);
  if (!event) return null;
  if (!event.repeat) return { event, scope: "single" };
  if (!happensOn(event, target.on)) return null;
  const earlier = occurrences(event, { from: new Date(0), to: event.startsAt > new Date(Date.parse(target.on) + 2 * DAY) ? event.startsAt : new Date(Date.parse(target.on) + 2 * DAY) }).some((o) => o.on < target.on);
  return { event, scope: target.scope === "later" && !earlier ? "all" : target.scope };
}

export const ruleColumns = (rule: EventRule) => ({ starts_at: rule.startsAt, ends_at: rule.endsAt, time_zone: rule.timeZone, all_day: Boolean(rule.allDay), repeats: rule.repeat, repeats_until: rule.repeatUntil, skipped: rule.skipped });

/** Takes dates out of a repeating event: one, or `on` and all after it. With none left, the event goes. */
async function cut(db: Db, event: StoredEvent, on: string, scope: "one" | "later") {
  const rule: EventRule = scope === "one" ? { ...event, skipped: [...event.skipped, on] } : { ...event, repeatUntil: addDays(on, -1), skipped: event.skipped.filter((d) => d < on) };
  if (lastEnd(rule)) await db`update public.admin_events set skipped = ${rule.skipped}::date[], repeats_until = ${rule.repeatUntil}, updated_at = now() where id = ${event.id}`;
  else await db`delete from public.admin_events where id = ${event.id}`;
  await queueAdminEvent(db, event.id);
}

/**
 * Adds an event, or with `target` changes one, and queues it for Google. Changing one date of a
 * repeating event takes it out and makes an event of its own; changing the later ones ends the old
 * event and starts another. Answers "gone" when it was deleted meanwhile, or "guests" when someone
 * new on it can't be invited.
 */
export async function saveAdminEvent(db: Db, by: string, input: EventInput, target?: Target): Promise<{ id: string } | "gone" | "guests"> {
  const found = target ? await locate(db, target) : null;
  if (target && !found) return "gone";
  // Someone already on it may stay after leaving the team; only names the form offers can be added.
  const allowed = new Set([...(await listGuestOptions(db)), ...(found?.event.guests ?? [])].map((g) => g.key));
  if (input.guests.some((g) => !("email" in g) && !allowed.has(guestKey(g)))) return "guests";
  return db.begin(async (t) => {
    const tx = t as unknown as Db;
    const own: EventRule = { startsAt: input.startsAt, endsAt: input.endsAt, timeZone: input.timeZone, allDay: input.allDay, repeat: input.repeat, repeatUntil: input.repeat ? input.repeatUntil : null, skipped: [] };
    const rule = !found || found.scope === "single" ? own : found.scope === "one" ? { ...own, repeat: null, repeatUntil: null } : moveRule(found.event, target!.on, inZone(input, found.event.timeZone), found.scope);
    const { skipped, ...columns } = ruleColumns(rule);
    const values = { title: input.title, meeting_link: input.meetingLink, place: input.place ?? null, description: input.description, ...columns };
    const replaces = found && (found.scope === "single" || found.scope === "all");
    if (found && (found.scope === "one" || found.scope === "later")) await cut(tx, found.event, target!.on, found.scope);
    const [row] = replaces
      ? await tx<{ id: string }[]>`update public.admin_events set ${tx(values)}, skipped = ${skipped}::date[], updated_at = now() where id = ${found.event.id} returning id`
      : await tx<{ id: string }[]>`insert into public.admin_events ${tx({ ...values, created_by: by })} returning id`;
    if (!row) return "gone" as const;
    if (!replaces && skipped.length) await tx`update public.admin_events set skipped = ${skipped}::date[] where id = ${row.id}`;
    await tx`delete from public.admin_event_guests where event_id = ${row.id}`;
    for (const g of input.guests) {
      await tx`
        insert into public.admin_event_guests (event_id, profile_id, group_id, email)
        values (${row.id}, ${"profileId" in g ? g.profileId : null}, ${"groupId" in g ? g.groupId : null}, ${"email" in g ? g.email : null})
      `;
    }
    await queueAdminEvent(tx, row.id);
    return { id: row.id };
  }) as Promise<{ id: string } | "gone">;
}

/** Deletes an event, or some dates of a repeating one, which takes it off its guests' calendars. */
export async function deleteAdminEvent(db: Db, target: Target): Promise<boolean> {
  const found = await locate(db, target);
  if (!found) return false;
  if (found.scope === "one" || found.scope === "later") {
    await cut(db, found.event, target.on, found.scope);
    return true;
  }
  const rows = await db`delete from public.admin_events where id = ${target.id} returning id`;
  if (rows.length) await queueAdminEvent(db, target.id);
  return rows.length > 0;
}
