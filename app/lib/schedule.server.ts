import { adminEventPath, eventKey, inZone, type AdminEvent } from "~/lib/admin-events";
import type { Db } from "~/lib/db.server";
import type { RichDoc } from "~/lib/rich-text";
import { isUuid } from "~/lib/uuid";

/**
 * The session's photo, and what stands in when it has none: the creator's picture and name, then
 * its event's image. A session whose creator's account is gone falls back to its current host.
 */
export const PHOTO_COLUMNS = `s.image_key as "imageKey", creator.avatar_key as "hostAvatarKey",
  nullif(trim(concat_ws(' ', creator.first_name, creator.last_name)), '') as "hostName",
  (select event.image_key from public.editions event where event.id = s.edition_id) as "eventImageKey"`;
export const CREATOR_JOIN = `left join lateral (
  select p.avatar_key, p.first_name, p.last_name from public.profiles p
  where p.id = coalesce(s.created_by, (select h.profile_id from public.session_hosts h where h.session_id = s.id and h.role = 'host' limit 1))
) creator on true`;

/**
 * Whether a session repeats: it has another published date in its series. No part numbers, so
 * nobody reads a later date as needing the earlier ones. And whether it continues year round on
 * Liminal Calendar.
 */
const SERIES_COLUMNS = `exists (
  select 1 from public.sessions o
  where s.series_id is not null and o.series_id = s.series_id and o.id <> s.id and o.published
) as "recurring", s.year_round as "yearRound"`;

/** A published session as members see it on the calendar. */
export type ScheduledSession = {
  id: string;
  title: string;
  sessionTypes: string[];
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  city: string | null;
  /** Host and co-host names, host first. */
  hosts: string[];
  /** The session's photo, and the picture and name of the host who created it, its fallback. */
  imageKey: string | null;
  hostAvatarKey: string | null;
  hostName: string | null;
  /** Its Limicon's event image, for when the host has no picture either. */
  eventImageKey: string | null;
  /** Whether it's one date of a repeating session, with others on the calendar. */
  recurring: boolean;
  /** Whether it continues beyond Limicon on Liminal Calendar ("Offered Year Round"). */
  yearRound: boolean;
  /** About this session: plain text for the card's preview, and the formatted document. */
  description: string | null;
  descriptionDoc: RichDoc | null;
  /** The viewer's RSVP, if they have one, or "hosting" when they host it (hosts are always going). */
  myRsvp: "registered" | "hosting" | null;
  /** Set on an Organizing Team event the viewer is invited to, which My Schedule shows among their sessions. `href` is null for guests outside the team, who can't open its calendar. */
  meeting?: { href: string | null; link: string | null; allDay?: boolean };
  /** What else the viewer is booked for at the same time, when they're going to this. */
  clashes?: string[];
};

/** An Organizing Team event as an entry of My Schedule. `opens` is whether the viewer can open the team's calendar. */
export function meetingEntry(event: AdminEvent, zone: string, opens: boolean): ScheduledSession {
  // Whole days stay on their dates, whatever the zone.
  const at = inZone(event, zone);
  return {
    id: eventKey(event), title: event.title, sessionTypes: [], startsAt: at.startsAt, endsAt: at.endsAt, timeZone: zone, city: null, hosts: [],
    imageKey: null, hostAvatarKey: null, hostName: null, eventImageKey: null, recurring: false, yearRound: false, description: event.description, descriptionDoc: null, myRsvp: null,
    meeting: { href: opens ? adminEventPath(event, zone) : null, link: event.meetingLink, allDay: Boolean(event.allDay) },
  };
}

/** Everything a session's page shows to members (CAL-10). */
export type SessionDetails = ScheduledSession & {
  intention: string | null;
  experience: string[];
  /**
   * Whether the viewer gets its Join link: it has a meeting link, and they're going to it or host
   * it. The meeting's own address never reaches the page; the Join link records who came.
   */
  canJoin: boolean;
  /** Whether the host has added a meeting link, for members who can't see it yet. */
  hasMeetingLink: boolean;
  venueNote: string | null;
  privacy: "private" | "participants" | "members" | "public";
  /** Whether the host lets the AI assistant record, which it may do even when the host doesn't. */
  botsMayRecord: boolean;
  /** Whether the viewer hosts it, so the page can offer to edit. */
  viewerHosts: boolean;
};

export type ScheduleFilters = {
  /** The member looking, whose RSVPs show on each session. */
  viewerId: string;
  /** My Schedule: only sessions the viewer has RSVPed to or hosts (CAL-7). */
  mineOnly: boolean;
  /** Hosting: only sessions the viewer hosts or co-hosts. */
  hostingOnly?: boolean;
  /** Only sessions ending after this instant, or starting before it when `past` is set. */
  now: Date;
  past: boolean;
  /**
   * The 3 Day and Monthly views: sessions starting from `from` up to `to`, finished or not, soonest
   * first. Replaces the upcoming-or-past choice.
   */
  range?: { from: Date; to: Date } | null;
  sessionType: string | null;
  keyword: string | null;
};

/**
 * The edition's published sessions, filtered. The keyword matches titles, descriptions and host
 * names, ignoring case. Upcoming sessions come soonest first; with `past`,
 * finished ones come most recent first. Members see only published sessions on the calendar.
 */
export async function listScheduledSessions(
  sql: Db,
  editionId: number,
  filters: ScheduleFilters,
): Promise<ScheduledSession[]> {
  const pattern = filters.keyword ? `%${filters.keyword.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return sql<ScheduledSession[]>`
    select s.id, s.title, s.session_types as "sessionTypes", ${sql.unsafe(PHOTO_COLUMNS)}, ${sql.unsafe(SERIES_COLUMNS)},
           s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone", s.city,
           coalesce((
             select array_agg(
               coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'A Limicon member')
               order by h.role = 'co-host', p.first_name, p.last_name
             )
             from public.session_hosts h join public.profiles p on p.id = h.profile_id
             where h.session_id = s.id
           ), '{}') as hosts,
           s.description, s.description_doc as "descriptionDoc",
           case when hosting.profile_id is not null then 'hosting' else mine.status end as "myRsvp"
    from public.sessions s
    ${sql.unsafe(CREATOR_JOIN)}
    left join public.session_rsvps mine on mine.session_id = s.id and mine.profile_id = ${filters.viewerId}
    left join public.session_hosts hosting on hosting.session_id = s.id and hosting.profile_id = ${filters.viewerId}
    where s.edition_id = ${editionId}
      and s.published
      and (not ${filters.mineOnly} or mine.status is not null or hosting.profile_id is not null)
      and (not ${filters.hostingOnly ?? false} or hosting.profile_id is not null)
      and ${
        filters.range
          ? sql`s.starts_at >= ${filters.range.from} and s.starts_at < ${filters.range.to}`
          : filters.past
            ? sql`s.ends_at <= ${filters.now}`
            : sql`s.ends_at > ${filters.now}`
      }
      and (${filters.sessionType}::text is null or ${filters.sessionType} = any (s.session_types))
      and (
        ${pattern}::text is null
        or s.title ilike ${pattern}
        or s.description ilike ${pattern}
        or exists (
          select 1 from public.session_hosts h join public.profiles p on p.id = h.profile_id
          where h.session_id = s.id and concat_ws(' ', p.first_name, p.last_name) ilike ${pattern}
        )
      )
    order by ${filters.past && !filters.range ? sql`s.starts_at desc` : sql`s.starts_at asc`}, s.title
  `;
}

/**
 * A published session in the edition, for its page; null if there's no such session. The
 * meeting link stays on the server: the page gets the Join link instead, for members going to it
 * and its hosts.
 */
export async function getSessionDetails(
  sql: Db,
  sessionId: string,
  editionId: number,
  viewerId: string,
): Promise<SessionDetails | null> {
  if (!isUuid(sessionId)) return null;
  const [row] = await sql<SessionDetails[]>`
    select s.id, s.title, s.session_types as "sessionTypes", ${sql.unsafe(PHOTO_COLUMNS)}, ${sql.unsafe(SERIES_COLUMNS)},
           s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone", s.city,
           coalesce((
             select array_agg(
               coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'A Limicon member')
               order by h.role = 'co-host', p.first_name, p.last_name
             )
             from public.session_hosts h join public.profiles p on p.id = h.profile_id
             where h.session_id = s.id
           ), '{}') as hosts,
           s.description, s.description_doc as "descriptionDoc", s.intention, s.experience,
           s.meeting_link is not null and (hosting.profile_id is not null or mine.status is not distinct from 'registered') as "canJoin",
           s.meeting_link is not null as "hasMeetingLink",
           s.venue_note as "venueNote", s.privacy,
           coalesce(s.ai_assistant_allowed and 'recording' = any(s.ai_permissions), false) as "botsMayRecord",
           exists (
             select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${viewerId}
           ) as "viewerHosts",
           case when hosting.profile_id is not null then 'hosting' else mine.status end as "myRsvp"
    from public.sessions s
    ${sql.unsafe(CREATOR_JOIN)}
    left join public.session_rsvps mine on mine.session_id = s.id and mine.profile_id = ${viewerId}
    left join public.session_hosts hosting on hosting.session_id = s.id and hosting.profile_id = ${viewerId}
    where s.id = ${sessionId} and s.edition_id = ${editionId} and s.published
  `;
  return row ?? null;
}

/**
 * A marker that changes whenever the edition's calendar does: a session published, edited,
 * unpublished or deleted. Open calendar pages compare it to notice changes (CAL-4).
 */
export async function scheduleVersion(sql: Db, editionId: number): Promise<string> {
  const [row] = await sql<{ version: string }[]>`
    select concat_ws(':', count(*) filter (where published), max(updated_at)::text, count(*)) as version
    from public.sessions
    where edition_id = ${editionId}
  `;
  return row?.version ?? "";
}
