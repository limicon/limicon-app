/**
 * Liminal Calendar's data (docs/feature-liminal-calendar.md): its events, which are every
 * published year-round session, the viewer's access, and people's Liminal roles. Callers check
 * access with `liminalAccess` first.
 */
import { redirect } from "react-router";

import type { RequestServices } from "~/context";
import type { Db } from "~/lib/db.server";
import { liminalAccess, type LiminalAccess, type LiminalRole, type MemberQuery } from "~/lib/liminal";
import type { RichDoc } from "~/lib/rich-text";
import { CREATOR_JOIN, PHOTO_COLUMNS } from "~/lib/schedule.server";
import { maskEmail } from "~/lib/sessions.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOBODY = "00000000-0000-0000-0000-000000000000";
const DISPLAY_NAME = "coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), 'A Liminal member')";

/** The viewer's access to Liminal Calendar, from their Limicon membership and Liminal role. */
export async function getLiminalAccess(services: RequestServices): Promise<LiminalAccess & { userId: string | null }> {
  const viewer = services.viewer;
  if (!viewer) return { ...liminalAccess({ signedIn: false, deactivated: false, role: null, limiconAdmin: false, limiconMember: false }), userId: null };
  const membership = await services.membership();
  const [row] = await services.db()<{ role: LiminalRole }[]>`select liminal_role as role from public.profiles where id = ${viewer.userId}`;
  return {
    ...liminalAccess({
      signedIn: true,
      deactivated: membership.status === "deactivated",
      role: row?.role ?? null,
      limiconAdmin: membership.isAdmin,
      limiconMember: membership.status === "member",
    }),
    userId: viewer.userId,
  };
}

/** An event as Liminal Calendar lists it. */
export type LiminalEvent = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  city: string | null;
  inPerson: boolean;
  hosts: string[];
  imageKey: string | null;
  hostAvatarKey: string | null;
  hostName: string | null;
  description: string | null;
  descriptionDoc: RichDoc | null;
  /** Set for a date during Limicon, which is for its ticket holders (LIM-8a). */
  editionId: number | null;
  /** Whether it's one date of a repeating event, with others on the calendar. */
  recurring: boolean;
  myRsvp: "registered" | "waitlisted" | "hosting" | null;
};

const EVENT_COLUMNS = `s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone", s.city,
  'in_person' = any (s.session_types) as "inPerson", ${PHOTO_COLUMNS},
  coalesce((
    select array_agg(${DISPLAY_NAME} order by h.role = 'co-host', p.first_name, p.last_name)
    from public.session_hosts h join public.profiles p on p.id = h.profile_id
    where h.session_id = s.id
  ), '{}') as hosts,
  s.description, s.description_doc as "descriptionDoc", s.edition_id::int as "editionId",
  exists (
    select 1 from public.sessions o
    where s.series_id is not null and o.series_id = s.series_id and o.id <> s.id and o.published
  ) as recurring`;

/**
 * Liminal Calendar's events: published year-round sessions, upcoming ones soonest first, or with
 * `past` finished ones most recent first. `keyword` matches titles, descriptions and host names.
 */
export async function listLiminalEvents(
  sql: Db,
  args: { viewerId: string | null; now: Date; past: boolean; keyword: string | null; limit?: number },
): Promise<LiminalEvent[]> {
  const viewer = args.viewerId ?? NOBODY;
  const pattern = args.keyword ? `%${args.keyword.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return sql<LiminalEvent[]>`
    select ${sql.unsafe(EVENT_COLUMNS)},
           case when hosting.profile_id is not null then 'hosting' else mine.status end as "myRsvp"
    from public.sessions s
    ${sql.unsafe(CREATOR_JOIN)}
    left join public.session_rsvps mine on mine.session_id = s.id and mine.profile_id = ${viewer}
    left join public.session_hosts hosting on hosting.session_id = s.id and hosting.profile_id = ${viewer}
    where s.published and s.year_round and s.starts_at is not null
      and ${args.past ? sql`s.ends_at <= ${args.now}` : sql`s.ends_at > ${args.now}`}
      and (${pattern}::text is null or s.title ilike ${pattern} or s.description ilike ${pattern}
        or exists (
          select 1 from public.session_hosts h join public.profiles p on p.id = h.profile_id
          where h.session_id = s.id and concat_ws(' ', p.first_name, p.last_name) ilike ${pattern}
        ))
    order by ${args.past ? sql`s.starts_at desc` : sql`s.starts_at asc`}
    limit ${args.limit ?? 300}
  `;
}

/** An event's page: the meeting link and venue only for people going to it, and its hosts. */
export type LiminalEventDetails = LiminalEvent & {
  meetingLink: string | null;
  hasMeetingLink: boolean;
  venueNote: string | null;
  viewerHosts: boolean;
};

export async function getLiminalEvent(sql: Db, sessionId: string, viewerId: string | null): Promise<LiminalEventDetails | null> {
  if (!UUID.test(sessionId)) return null;
  const viewer = viewerId ?? NOBODY;
  const [row] = await sql<LiminalEventDetails[]>`
    select ${sql.unsafe(EVENT_COLUMNS)},
           case when hosting.profile_id is not null then 'hosting' else mine.status end as "myRsvp",
           case when hosting.profile_id is not null or mine.status = 'registered' then s.meeting_link end as "meetingLink",
           s.meeting_link is not null as "hasMeetingLink",
           case when hosting.profile_id is not null or mine.status = 'registered' then s.venue_note end as "venueNote",
           hosting.profile_id is not null as "viewerHosts"
    from public.sessions s
    ${sql.unsafe(CREATOR_JOIN)}
    left join public.session_rsvps mine on mine.session_id = s.id and mine.profile_id = ${viewer}
    left join public.session_hosts hosting on hosting.session_id = s.id and hosting.profile_id = ${viewer}
    where s.id = ${sessionId} and s.published and s.year_round and s.starts_at is not null
  `;
  return row ?? null;
}

/** An event a Liminal host has, for their Hosting list. */
export type LiminalHosted = {
  id: string;
  title: string;
  published: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  timeZone: string;
  /** Set for a Limicon session, which is edited on Limicon (LIM-16). */
  editionId: number | null;
};

/** The year-round events someone hosts or co-hosts that haven't ended, drafts included. */
export async function listLiminalHosted(sql: Db, userId: string): Promise<LiminalHosted[]> {
  return sql<LiminalHosted[]>`
    select s.id, s.title, s.published, s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone",
           s.edition_id::int as "editionId"
    from public.sessions s
    join public.session_hosts h on h.session_id = s.id and h.profile_id = ${userId}
    where s.year_round and (s.ends_at is null or s.ends_at > now())
    order by s.starts_at asc nulls last, s.created_at asc
    limit 200
  `;
}

/**
 * Whether the viewer may edit a year-round session on Liminal Calendar (LIM-16): a Liminal host
 * who hosts or co-hosts it, or a Limicon admin. It's the same session as on Limicon's schedule,
 * so the edit shows on both.
 */
export async function canEditLiminalEvent(
  sql: Db,
  sessionId: string,
  viewer: { userId: string; canHost: boolean; canEditAny: boolean },
): Promise<boolean> {
  if (!UUID.test(sessionId)) return false;
  const rows = await sql`
    select 1 from public.sessions s
    where s.id = ${sessionId} and s.year_round
      and (${viewer.canEditAny} or (${viewer.canHost} and exists (
        select 1 from public.session_hosts h where h.session_id = s.id and h.profile_id = ${viewer.userId}
      )))
  `;
  return rows.length > 0;
}

/** The last day of a session's Limicon, if it belongs to one, for the date checks when it's edited. */
export async function sessionEditionWindow(sql: Db, sessionId: string): Promise<{ editionId: number | null; lastDay: string | null }> {
  const [row] = await sql<{ editionId: number | null; lastDay: string | null }[]>`
    select s.edition_id::int as "editionId", to_char(e.ends_on, 'YYYY-MM-DD') as "lastDay"
    from public.sessions s left join public.editions e on e.id = s.edition_id
    where s.id = ${sessionId}
  `;
  return row ?? { editionId: null, lastDay: null };
}

/** Someone found by Liminal's people search, with a masked email to tell apart people of the same name. */
export type LiminalPerson = { id: string; name: string; hint: string; role: LiminalRole };

/**
 * Active accounts matching a name or a whole email address, ignoring case, for the co-host search.
 * Every account is a Liminal member.
 */
export async function findLiminalPeople(sql: Db, query: string, limit = 8): Promise<LiminalPerson[]> {
  const q = query.replace(/^@/, "").trim().slice(0, 100);
  if (!q) return [];
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await sql<(Omit<LiminalPerson, "hint"> & { email: string | null })[]>`
    select p.id, ${sql.unsafe(DISPLAY_NAME)} as name, u.email, p.liminal_role as role
    from public.profiles p join auth.users u on u.id = p.id
    where p.deactivated_at is null
      and (concat_ws(' ', p.first_name, p.last_name) ilike ${pattern} or lower(u.email) = lower(${q}))
    order by p.first_name, p.last_name
    limit ${limit}
  `;
  return rows.map(({ email, ...person }) => ({ ...person, hint: maskEmail(email) }));
}

/** The ids in `ids` that aren't active accounts, so can't co-host on Liminal Calendar. */
export async function inactiveLiminalPeople(sql: Db, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await sql<{ id: string }[]>`
    select c.id::text as id from unnest(${ids}::uuid[]) as c(id)
    where not exists (select 1 from public.profiles p where p.id = c.id and p.deactivated_at is null)
  `;
  return rows.map((row) => row.id);
}

/** A row of View members' chart. */
/** `hint` is a masked email, enough to tell apart two people of the same name without showing addresses. */
export type LiminalMember = { id: string; name: string; hint: string; joinedAt: Date; role: LiminalRole };

/**
 * Every active account, as Liminal Calendar's members, for View members (LIM-13): matching a name
 * or email when `q` is set, with the role filter and sort. At most `limit` rows.
 */
export async function listLiminalMembers(sql: Db, query: MemberQuery, limit = 1000): Promise<LiminalMember[]> {
  const pattern = query.q ? `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const role = query.role === "all" ? null : query.role;
  const order = {
    name: sql`lower(${sql.unsafe(DISPLAY_NAME)}) asc`,
    "name-desc": sql`lower(${sql.unsafe(DISPLAY_NAME)}) desc`,
    newest: sql`p.created_at desc`,
    oldest: sql`p.created_at asc`,
    role: sql`case p.liminal_role when 'manager' then 0 when 'host' then 1 else 2 end, lower(${sql.unsafe(DISPLAY_NAME)})`,
  }[query.sort];
  const rows = await sql<(Omit<LiminalMember, "hint"> & { email: string | null })[]>`
    select p.id, ${sql.unsafe(DISPLAY_NAME)} as name, u.email, p.created_at as "joinedAt", p.liminal_role as role
    from public.profiles p join auth.users u on u.id = p.id
    where p.deactivated_at is null
      and (${pattern}::text is null or concat_ws(' ', p.first_name, p.last_name) ilike ${pattern} or u.email ilike ${pattern})
      and (${role}::text is null or coalesce(p.liminal_role, 'member') = ${role})
    order by ${order}, p.id
    limit ${limit}
  `;
  return rows.map(({ email, ...member }) => ({ ...member, hint: maskEmail(email) }));
}

/** Someone's current Liminal role, or undefined when there's no such account. */
export async function getLiminalRole(sql: Db, profileId: string): Promise<LiminalRole | undefined> {
  if (!UUID.test(profileId)) return undefined;
  const [row] = await sql<{ role: LiminalRole }[]>`select liminal_role as role from public.profiles where id = ${profileId}`;
  return row ? row.role : undefined;
}

/** Sets someone's Liminal role. Callers check `canSetRole` first. */
export async function setLiminalRole(sql: Db, profileId: string, role: LiminalRole) {
  await sql`update public.profiles set liminal_role = ${role} where id = ${profileId}`;
}

/**
 * For Liminal pages that need an account: sends guests to sign in and back, and returns the
 * viewer's access.
 */
export async function requireLiminalAccount(services: RequestServices, request: Request) {
  const access = await getLiminalAccess(services);
  if (!access.userId) {
    const path = new URL(request.url).pathname.replace(/\.data$/, "");
    throw redirect(`/liminal/sign-in?next=${encodeURIComponent(path)}`);
  }
  return { ...access, userId: access.userId };
}
