import { parseDate } from "~/lib/calendar";
import type { Db } from "~/lib/db.server";
import { storedAnswers } from "~/lib/form-builder";
import { describeError } from "~/lib/log-error";
import { duplicateFormInput, nextSeriesDate, OPEN_SERIES_WEEKS, type Person, type RepeatDate, type SessionValues } from "~/lib/session-form";
import type { OverlappingSession } from "~/lib/session-overlap";
import { instantToZoned } from "~/lib/zoned-time";
import type { TakeOffImpact } from "~/lib/take-off";
import { isUuid } from "~/lib/uuid";

/** A session as its hosts see it in the editor. */
export type EditableSession = Omit<SessionValues, "repeats" | "afterEvent" | "openSeries"> & {
  id: string;
  published: boolean;
  /** The member who created it, who can't be added again as a co-host. */
  hostId: string | null;
  coHosts: Person[];
  /** Whether it has a series already, so it can't be given another. */
  inSeries: boolean;
};

/** A member found by the co-host search, with a masked email to tell apart people of the same name. */
export type MemberMatch = Person & { hint: string };

/** A session in the host's own list. */
export type HostedSession = {
  id: string;
  title: string;
  published: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  timeZone: string;
  role: "host" | "co-host";
};

/** The description document as a jsonb parameter, or null. */
const descriptionJson = (sql: Db, v: SessionValues) => (v.descriptionDoc ? sql.json(v.descriptionDoc as never) : null);

/** A profile's name as members see it. */
const DISPLAY_NAME = "coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'A Limicon member')";

export async function hasAcceptedGuidelines(sql: Db, userId: string, editionId: number) {
  const rows = await sql`
    select 1 from public.host_guideline_acceptances
    where profile_id = ${userId} and edition_id = ${editionId}
  `;
  return rows.length > 0;
}

/** Records that the member accepted this edition's host guidelines (SES-2). Accepting twice is harmless. */
export async function acceptGuidelines(sql: Db, userId: string, editionId: number) {
  await sql`
    insert into public.host_guideline_acceptances (profile_id, edition_id)
    values (${userId}, ${editionId})
    on conflict do nothing
  `;
}

/** The sessions this member hosts or co-hosts in an edition, soonest first, undated drafts last. */
export async function listHostedSessions(sql: Db, userId: string, editionId: number): Promise<HostedSession[]> {
  return sql<HostedSession[]>`
    select s.id, s.title, s.published, s.starts_at as "startsAt", s.ends_at as "endsAt",
           s.time_zone as "timeZone", h.role
    from public.sessions s
    join public.session_hosts h on h.session_id = s.id and h.profile_id = ${userId}
    where s.edition_id = ${editionId}
    order by s.starts_at asc nulls last, s.created_at asc
  `;
}

/** Someone editing sessions: hosts reach the dates they host or co-host, and admins every one. */
export type SessionEditor = { userId: string; isAdmin: boolean };

/** Whether `editor` may change the session `o`, one date of a series. */
const mayChange = (sql: Db, editor: SessionEditor) => sql`(
  ${editor.isAdmin} or exists (select 1 from public.session_hosts mine where mine.session_id = o.id and mine.profile_id = ${editor.userId})
)`;

/**
 * A session the viewer may edit: one they host or co-host, or any session for an admin.
 * Returns null otherwise, including for ids that don't exist.
 */
export async function getEditableSession(
  sql: Db,
  sessionId: string,
  viewer: SessionEditor,
): Promise<EditableSession | null> {
  if (!isUuid(sessionId)) return null;
  const [row] = await sql<EditableSession[]>`
    select s.id, s.published, s.title, s.description, s.description_doc as "descriptionDoc", s.intention,
           s.image_key as "imageKey", s.session_types as "sessionTypes", s.experience,
           s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone",
           s.meeting_link as "meetingLink", s.city, s.venue_note as "venueNote",
           s.privacy, s.ai_assistant_allowed as "aiAssistantAllowed", s.ai_permissions as "aiPermissions",
           s.added_answers as added, s.year_round as "yearRound", s.series_id is not null as "inSeries",
           (select h.profile_id from public.session_hosts h where h.session_id = s.id and h.role = 'host' limit 1) as "hostId",
           array(
             select h.profile_id::text from public.session_hosts h join public.profiles p on p.id = h.profile_id
             where h.session_id = s.id and h.role = 'co-host' order by p.first_name, p.last_name
           ) as "coHostIds",
           coalesce((
             select json_agg(json_build_object('id', p.id, 'name', ${sql.unsafe(DISPLAY_NAME)}) order by p.first_name, p.last_name)
             from public.session_hosts h join public.profiles p on p.id = h.profile_id
             where h.session_id = s.id and h.role = 'co-host'
           ), '[]') as "coHosts"
    from public.sessions s
    where s.id = ${sessionId}
      and (
        ${viewer.isAdmin}
        or exists (select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${viewer.userId})
      )
  `;
  return row ?? null;
}

/** An earlier session's answers for a new one `viewer` will host, or null unless they may edit the earlier one. */
export async function getSessionToDuplicate(sql: Db, sessionId: string, viewer: SessionEditor) {
  const session = await getEditableSession(sql, sessionId, viewer);
  if (!session) return null;
  const [host] = session.hostId
    ? await sql<Person[]>`select p.id, ${sql.unsafe(DISPLAY_NAME)} as name from public.profiles p where p.id = ${session.hostId}`
    : [];
  return { id: session.id, title: session.title, input: duplicateFormInput(session, viewer.userId, host ?? null), added: session.added };
}

/** Creates a session with the member as its host, and returns its id. */
export async function createSession(
  sql: Db,
  /** `editionId` is null for an event created on Liminal Calendar, which no Limicon lists. */
  args: { userId: string; editionId: number | null; values: SessionValues; publish: boolean },
): Promise<string> {
  const { userId, editionId, values: v, publish } = args;
  // A repeating session is one session per date, linked by a series id (docs/feature-sessions.md).
  const seriesId = v.repeats.length ? crypto.randomUUID() : null;
  const dates: SessionDate[] = [
    { startsAt: v.startsAt, endsAt: v.endsAt, afterEvent: v.afterEvent },
    ...v.repeats,
  ];
  return sql.begin(async (tx) => {
    const ids: string[] = [];
    if (seriesId && v.openSeries) await tx`insert into public.session_series (id, repeat) values (${seriesId}, ${v.openSeries})`;
    for (const date of dates) {
      ids.push(await insertDate(tx as unknown as Db, date, { values: v, publish, editionId, seriesId, createdBy: userId, hostId: userId }));
    }
    if (publish) await makeLiminalHosts(tx as unknown as Db, ids[0]!);
    return ids[0]!;
  }) as Promise<string>;
}

type SessionDate = Omit<RepeatDate, "startsAt" | "endsAt"> & { startsAt: Date | null; endsAt: Date | null };

/** Adds a session on one date, with its host and co-hosts, and returns its id. */
async function insertDate(
  sql: Db,
  date: SessionDate,
  { values: v, publish, editionId, seriesId, createdBy, hostId }: {
    values: SessionValues; publish: boolean; editionId: number | null; seriesId: string | null; createdBy: string | null; hostId: string | null;
  },
): Promise<string> {
  // A date the host gave its own title or description; the rest share the first one's.
  const title = date.title ?? v.title;
  const description = date.descriptionDoc !== undefined ? (date.description ?? null) : v.description;
  const doc = date.descriptionDoc !== undefined ? (date.descriptionDoc ? sql.json(date.descriptionDoc as never) : null) : descriptionJson(sql, v);
  const [row] = await sql<{ id: string }[]>`
    insert into public.sessions (
      edition_id, created_by, published, title, description, description_doc, intention, image_key, session_types,
      experience, starts_at, ends_at, time_zone, meeting_link, city, venue_note,
      privacy, ai_assistant_allowed, ai_permissions, series_id, added_answers, year_round
    ) values (
      ${date.afterEvent ? null : editionId}, ${createdBy}, ${publish}, ${title}, ${description}, ${doc}, ${v.intention}, ${v.imageKey},
      ${v.sessionTypes}::text[], ${v.experience}::text[], ${date.startsAt}, ${date.endsAt},
      ${v.timeZone}, ${v.meetingLink}, ${v.city}, ${v.venueNote},
      ${v.privacy}, ${v.aiAssistantAllowed}, ${v.aiPermissions}::text[], ${seriesId}, ${sql.json((v.added ?? []) as never)}, ${v.yearRound}
    )
    returning id
  `;
  if (hostId) await sql`insert into public.session_hosts (session_id, profile_id, role) values (${row!.id}, ${hostId}, 'host')`;
  await saveCoHosts(sql, row!.id, v.coHostIds);
  return row!.id;
}

/**
 * Makes a saved session the first date of a series and adds its further dates, for the same host
 * whoever is editing. Returns how many it added: none if the session already has a series.
 */
async function startSeries(sql: Db, sessionId: string, v: SessionValues, publish: boolean, editionId: number | null): Promise<number> {
  const [own] = await sql<{ createdBy: string | null; hostId: string | null }[]>`
    select created_by as "createdBy",
      (select h.profile_id from public.session_hosts h where h.session_id = s.id and h.role = 'host' limit 1) as "hostId"
    from public.sessions s where id = ${sessionId} and series_id is null for update
  `;
  if (!own) return 0;
  const seriesId = crypto.randomUUID();
  if (v.openSeries) await sql`insert into public.session_series (id, repeat) values (${seriesId}, ${v.openSeries})`;
  await sql`update public.sessions set series_id = ${seriesId} where id = ${sessionId}`;
  for (const date of v.repeats) await insertDate(sql, date, { values: v, publish, editionId, seriesId, ...own });
  return v.repeats.length;
}

/** The edition's published sessions running at any point in the window, but `exceptId`, soonest first. */
export async function listOverlappingSessions(
  sql: Db, editionId: number, window: { startsAt: Date; endsAt: Date }, exceptId: string | null, limit = 5,
): Promise<OverlappingSession[]> {
  const rows = await sql<{ id: string; title: string; startsAt: Date; endsAt: Date }[]>`
    select id, title, starts_at as "startsAt", ends_at as "endsAt"
    from public.sessions
    where edition_id = ${editionId} and published and starts_at < ${window.endsAt} and ends_at > ${window.startsAt}
      and id is distinct from ${exceptId}::uuid
    order by starts_at, title
    limit ${limit}
  `;
  return rows.map((r) => ({ ...r, startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString() }));
}

/** A date of a repeating session, for listing a session's other dates. */
export type SeriesDate = { id: string; startsAt: Date | null; endsAt: Date | null; timeZone: string; published: boolean };

/**
 * The other sessions in a session's series, soonest first: every one for its hosts and admins, or
 * only published ones for members (`publishedOnly`). Empty when the session doesn't repeat.
 */
export async function listOtherDates(sql: Db, sessionId: string, publishedOnly: boolean): Promise<SeriesDate[]> {
  if (!isUuid(sessionId)) return [];
  return sql<SeriesDate[]>`
    select o.id, o.starts_at as "startsAt", o.ends_at as "endsAt", o.time_zone as "timeZone", o.published
    from public.sessions s
    join public.sessions o on o.series_id = s.series_id and o.id <> s.id
    where s.id = ${sessionId} and (not ${publishedOnly} or o.published)
    order by o.starts_at asc nulls last
  `;
}

/**
 * Saves a session's fields and whether it's published. A year-round date moved past the event's last day leaves the edition, and one moved back into it joins `editionId`. Callers
 * check permission first. Liminal Calendar passes a null `editionId`, so its events never join one.
 * What it changes on the series' other dates reaches only those `editor` may change. Further dates to
 * repeat on (`values.repeats`) start a series; returns how many were added.
 */
export async function updateSession(sql: Db, sessionId: string, values: SessionValues, publish: boolean, editionId: number | null, editor: SessionEditor): Promise<number> {
  const v = values;
  return sql.begin(async (tx) => {
    if (!publish) await uninviteOnTakeOff(tx as unknown as Db, sessionId);
    await updateColumns(tx as unknown as Db, sessionId, v, publish, editionId);
    await saveCoHosts(tx as unknown as Db, sessionId, v.coHostIds);
    await saveYearRound(tx as unknown as Db, sessionId, v.yearRound, editor);
    const added = v.repeats.length ? await startSeries(tx as unknown as Db, sessionId, v, publish, editionId) : 0;
    if (publish) await makeLiminalHosts(tx as unknown as Db, sessionId);
    return added;
  }) as Promise<number>;
}

/**
 * Sets whether a session is year round on every date of its series, since the box describes the
 * series (LIM-2). Someone who hosts only some of the dates sets it on those.
 */
async function saveYearRound(sql: Db, sessionId: string, yearRound: boolean, editor: SessionEditor) {
  await sql`
    update public.sessions o set year_round = ${yearRound}, updated_at = now()
    from public.sessions s
    where s.id = ${sessionId}
      and (o.id = s.id or (s.series_id is not null and o.series_id = s.series_id))
      and o.year_round <> ${yearRound}
      and (o.id = s.id or ${mayChange(sql, editor)})
  `;
}

/**
 * A published Limicon session's hosts and co-hosts, on every date of its series, become Liminal
 * Calendar hosts (LIM-4), so they can keep hosting there between Limicons. Managers keep their
 * role, and taking the session down later takes nothing away.
 */
async function makeLiminalHosts(sql: Db, sessionId: string) {
  await sql`
    update public.profiles p set liminal_role = 'host'
    where p.liminal_role is null
      and p.id in (
        select h.profile_id from public.sessions s
        join public.sessions o on o.id = s.id or (s.series_id is not null and o.series_id = s.series_id)
        join public.session_hosts h on h.session_id = o.id
        where s.id = ${sessionId}
      )
  `;
}

async function updateColumns(sql: Db, sessionId: string, v: SessionValues, publish: boolean, editionId: number | null) {
  await sql`
    update public.sessions set
      edition_id = ${v.afterEvent && v.yearRound ? null : sql`coalesce(edition_id, ${editionId})`},
      published = ${publish}, title = ${v.title}, description = ${v.description},
      description_doc = ${descriptionJson(sql, v)},
      intention = ${v.intention}, image_key = ${v.imageKey},
      session_types = ${v.sessionTypes}::text[], experience = ${v.experience}::text[],
      starts_at = ${v.startsAt}, ends_at = ${v.endsAt}, time_zone = ${v.timeZone},
      meeting_link = ${v.meetingLink}, city = ${v.city}, venue_note = ${v.venueNote},
      privacy = ${v.privacy}, ai_assistant_allowed = ${v.aiAssistantAllowed},
      ai_permissions = ${v.aiPermissions}::text[],
      -- Publishing a draft from the list leaves its answers to added questions as they are.
      added_answers = ${v.added ? sql.json(v.added as never) : sql`added_answers`},
      updated_at = now()
    where id = ${sessionId}
  `;
}

/**
 * Whether a session's host is deactivated. They can't host, so the session can't be put on the
 * calendar unless it has already ended.
 */
export async function hostIsDeactivated(sql: Db, sessionId: string): Promise<boolean> {
  const rows = await sql`
    select 1 from public.session_hosts h join public.profiles p on p.id = h.profile_id
    where h.session_id = ${sessionId} and h.role = 'host' and p.deactivated_at is not null
  `;
  return rows.length > 0;
}

/** What taking a session off the calendar would affect, for the warning (`takeOffNotice`). */
export async function getTakeOffImpact(sql: Db, sessionId: string): Promise<TakeOffImpact> {
  const [row] = await sql<TakeOffImpact[]>`
    select (select count(*) from public.session_rsvps r where r.session_id = s.id)::int as registered,
           coalesce(s.ends_at <= now(), false) as ended
    from public.sessions s
    where s.id = ${sessionId}
  `;
  return row ?? { registered: 0, ended: false };
}

/**
 * Before a published session that hasn't ended is taken off the calendar, removes its RSVPs, so
 * publishing it again doesn't silently re-invite them. Ended sessions keep their RSVPs as the
 * record of who went. Either way the calendar sync cancels every invite. Call it before setting
 * `published` to false.
 */
export async function uninviteOnTakeOff(sql: Db, sessionId: string) {
  await sql`
    delete from public.session_rsvps r
    using public.sessions s
    where r.session_id = ${sessionId} and s.id = r.session_id
      and s.published and (s.ends_at is null or s.ends_at > now())
  `;
}

/**
 * Ends a session's series after `lastDate` ("YYYY-MM-DD", in each date's own time zone): deletes
 * the dates after it that haven't started, with their RSVPs and forms, and stops a series with no
 * end date from adding more (LIM-2a). Says how many dates it removed, and whether `sessionId` was
 * kept. Callers check that the member may edit `sessionId`; that covers its whole series, which
 * shares its hosts.
 */
export async function endSeries(sql: Db, sessionId: string, lastDate: string, editor: SessionEditor): Promise<{ removed: number; keptThis: boolean }> {
  if (!isUuid(sessionId) || !parseDate(lastDate)) return { removed: 0, keptThis: true };
  return sql.begin(async (tx) => {
    const [own] = await tx<{ seriesId: string | null }[]>`select series_id as "seriesId" from public.sessions where id = ${sessionId}`;
    if (!own?.seriesId) return { removed: 0, keptThis: true };
    if (!(await mayEndSeries(tx as unknown as Db, sessionId, editor))) throw new Response("Only someone hosting every upcoming date can end this series.", { status: 403 });
    await tx`delete from public.session_series where id = ${own.seriesId}`;
    const removed = await tx`
      delete from public.sessions
      where series_id = ${own.seriesId} and starts_at > now()
        and (starts_at at time zone time_zone)::date > ${lastDate}::date
      returning id
    `;
    return { removed: removed.length, keptThis: !removed.some((row) => row.id === sessionId) };
  }) as Promise<{ removed: number; keptThis: boolean }>;
}

/** Whether `editor` may end a session's series: they host or co-host every date still to come, or are an admin. */
export async function mayEndSeries(sql: Db, sessionId: string, editor: SessionEditor): Promise<boolean> {
  if (!isUuid(sessionId)) return false;
  const others = await sql`
    select 1 from public.sessions s join public.sessions o on o.series_id = s.series_id
    where s.id = ${sessionId} and (o.starts_at is null or o.starts_at > now()) and not ${mayChange(sql, editor)}
    limit 1
  `;
  return others.length === 0;
}

/** Whether a session belongs to a series with no end date, which End this series can stop. */
export async function isOpenSeries(sql: Db, sessionId: string): Promise<boolean> {
  if (!isUuid(sessionId)) return false;
  const rows = await sql`
    select 1 from public.sessions s join public.session_series r on r.id = s.series_id where s.id = ${sessionId}
  `;
  return rows.length > 0;
}

/**
 * Keeps each series with no end date created 12 weeks ahead (LIM-2a): copies the series' latest
 * date a week or two on, at the same clock time in its zone, with its hosts, until the window is
 * full. A date within an edition's days joins that edition, so a series also appears on a later
 * Limicon's schedule; others belong to Liminal Calendar only. Each series is locked while it's
 * extended, so overlapping runs don't add a date twice. A series whose dates are all gone ends. One
 * that fails is logged and skipped, so it can't hold up the rest.
 * Returns how many dates it added.
 */
export async function extendOpenSeries(sql: Db, now = new Date(), limit = 50): Promise<number> {
  const horizon = new Date(now.getTime() + OPEN_SERIES_WEEKS * 7 * 86_400_000);
  let added = 0;
  const series = await sql<{ id: string }[]>`select id from public.session_series order by created_at`;
  for (const { id } of series) {
    if (added >= limit) break;
    added += await (sql.begin(async (tx) => {
      const [locked] = await tx<{ repeat: "weekly" | "biweekly" }[]>`
        select repeat from public.session_series where id = ${id} for update skip locked
      `;
      if (!locked) return 0;
      let count = 0;
      while (count + added < limit) {
        const [latest] = await tx<{ id: string; startsAt: Date; endsAt: Date; timeZone: string }[]>`
          select id, starts_at as "startsAt", ends_at as "endsAt", time_zone as "timeZone"
          from public.sessions where series_id = ${id} and starts_at is not null
          order by starts_at desc limit 1
        `;
        if (!latest) {
          await tx`delete from public.session_series where id = ${id}`;
          return count;
        }
        if (latest.startsAt >= horizon) return count;
        const next = nextSeriesDate(latest, locked.repeat);
        const date = instantToZoned(next.startsAt, latest.timeZone).date;
        const [copy] = await tx<{ id: string }[]>`
          insert into public.sessions (
            edition_id, created_by, published, title, description, description_doc, intention, image_key,
            session_types, experience, starts_at, ends_at, time_zone, meeting_link, city, venue_note,
            privacy, ai_assistant_allowed, ai_permissions, series_id, added_answers, year_round
          )
          select
            -- A date during a Limicon joins its schedule, unless the series began on Liminal
            -- Calendar, with no session type besides in person (isLimiconSession).
            case when array_remove(session_types, 'in_person') <> '{}' then
              (select e.id from public.editions e where e.live and e.starts_on <= ${date}::date and e.ends_on >= ${date}::date order by e.year desc limit 1)
            end,
            created_by, published, title, description, description_doc, intention, image_key,
            session_types, experience, ${next.startsAt}, ${next.endsAt}, time_zone, meeting_link, city, venue_note,
            privacy, ai_assistant_allowed, ai_permissions, series_id, added_answers, true
          from public.sessions where id = ${latest.id}
          returning id
        `;
        await tx`
          insert into public.session_hosts (session_id, profile_id, role)
          select ${copy!.id}, profile_id, role from public.session_hosts where session_id = ${latest.id}
        `;
        count++;
      }
      return count;
    }) as Promise<number>).catch((error) => {
      console.error({ message: "Extending a series failed", series: id, error: describeError(error) });
      return 0;
    });
  }
  return added;
}

/** The dates of a session's series that start after it, for applying an edit to all of them. */
export async function laterSeriesDates(sql: Db, sessionId: string, editor: SessionEditor): Promise<string[]> {
  if (!isUuid(sessionId)) return [];
  const rows = await sql<{ id: string }[]>`
    select o.id from public.sessions s
    join public.sessions o on o.series_id = s.series_id and o.id <> s.id and o.starts_at > s.starts_at
    where s.id = ${sessionId} and ${mayChange(sql, editor)}
  `;
  return rows.map((row) => row.id);
}

/**
 * Copies an edited date's details to other dates of its series (`ids`): title, description,
 * where, meeting link and co-hosts. Each date also moves by `dayShift` days and takes the edited
 * date's start time, length and time zone, so "now on Thursdays at 7" carries through the series.
 * Limicon's own fields (types other than in person, recording) stay as each date has them.
 */
export async function applyToSeriesDates(
  sql: Db,
  ids: string[],
  v: SessionValues,
  when: { dayShift: number; start: string; lengthMinutes: number },
) {
  if (ids.length === 0) return;
  const inPerson = v.sessionTypes.includes("in_person");
  await sql`
    update public.sessions o set
      title = ${v.title}, description = ${v.description}, description_doc = ${descriptionJson(sql, v)},
      meeting_link = ${v.meetingLink}, city = ${v.city}, venue_note = ${v.venueNote},
      session_types = case when ${inPerson}
        then array(select distinct unnest(array_append(o.session_types, 'in_person')))
        else array_remove(o.session_types, 'in_person') end,
      time_zone = ${v.timeZone},
      starts_at = (((o.starts_at at time zone o.time_zone)::date + ${when.dayShift}::int) + ${when.start}::time) at time zone ${v.timeZone},
      ends_at = ((((o.starts_at at time zone o.time_zone)::date + ${when.dayShift}::int) + ${when.start}::time) at time zone ${v.timeZone})
        + make_interval(mins => ${when.lengthMinutes}::int),
      updated_at = now()
    where o.id = any (${ids}::uuid[])
  `;
  for (const id of ids) await saveCoHosts(sql, id, v.coHostIds);
}

/**
 * Deletes a session with its RSVPs and forms. The calendar sync still cancels its invites, since
 * `calendar_events` has no foreign key, and an admin can restore it all from the Archive. Hosts who
 * want to keep it take it off the calendar instead (docs/feature-sessions.md → Lifecycle). Callers
 * check permission first.
 */
export async function deleteSession(sql: Db, sessionId: string) {
  await sql`delete from public.sessions where id = ${sessionId}`;
}

/**
 * Sets a session's co-hosts to `ids`, leaving its host alone. Hosting counts as going, so a new
 * co-host's RSVP is removed.
 */
async function saveCoHosts(sql: Db, sessionId: string, ids: string[]) {
  await sql`
    delete from public.session_hosts
    where session_id = ${sessionId} and role = 'co-host' and not (profile_id = any (${ids}::uuid[]))
  `;
  await sql`
    insert into public.session_hosts (session_id, profile_id, role)
    select ${sessionId}, id, 'co-host' from unnest(${ids}::uuid[]) as id
    on conflict do nothing
  `;
  await sql`
    delete from public.session_rsvps r
    using public.session_hosts h
    where r.session_id = ${sessionId} and h.session_id = r.session_id and h.profile_id = r.profile_id
  `;
}

/**
 * Members who can co-host in the edition: ticket holders and admins, not deactivated. Matches
 * names, ignoring case, or a whole email address. At most `limit` results.
 */
export async function findMembers(sql: Db, editionId: number, query: string, limit = 8): Promise<MemberMatch[]> {
  const q = query.replace(/^@/, "").trim().slice(0, 100);
  if (!q) return [];
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await sql<(Person & { email: string | null })[]>`
    select p.id, ${sql.unsafe(DISPLAY_NAME)} as name, u.email
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.deactivated_at is null
      and (
        exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${editionId} and t.status in ('paid', 'comp'))
        or exists (select 1 from public.admin_permissions a where a.profile_id = p.id)
      )
      and (concat_ws(' ', p.first_name, p.last_name) ilike ${pattern} or lower(u.email) = lower(${q}))
    order by p.first_name, p.last_name
    limit ${limit}
  `;
  return rows.map(({ email, ...person }) => ({ ...person, hint: maskEmail(email) }));
}

/** The ids in `ids` that aren't members who can co-host in the edition. */
export async function ineligibleCoHosts(sql: Db, editionId: number, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await sql<{ id: string }[]>`
    select c.id::text as id from unnest(${ids}::uuid[]) as c(id)
    where not exists (
      select 1 from public.profiles p
      where p.id = c.id and p.deactivated_at is null
        and (
          exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${editionId} and t.status in ('paid', 'comp'))
          or exists (select 1 from public.admin_permissions a where a.profile_id = p.id)
        )
    )
  `;
  return rows.map((row) => row.id);
}

/** "a•••@example.org": enough to tell two people of the same name apart. */
export function maskEmail(email: string | null): string {
  if (!email) return "";
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}
