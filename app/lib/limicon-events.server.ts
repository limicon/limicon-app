/**
 * Limicon Events in the console (docs/feature-admin-console.md → Limicon Events): the list of every
 * year's event, creating one, making it live, and what its Guests, Sessions and Revenue tabs show.
 * The current event, which the site uses, is the latest live one (`getMembership`). Callers check
 * the viewer's privileges.
 */
import type { Db } from "~/lib/db.server";
import { saveEventDetails, type EventDetails } from "~/lib/event.server";
import { instantToZoned } from "~/lib/zoned-time";

export type LimiconEvent = {
  id: number;
  year: number;
  /** Its own name, or "Limicon" and the year until it has one. */
  name: string;
  startsAt: Date | null;
  endsAt: Date | null;
  startTimeZone: string | null;
  endTimeZone: string | null;
  live: boolean;
  /** The one the site, registration and the Members area use now. */
  current: boolean;
  ended: boolean;
};

const COLUMNS = `
  e.id::int as id, e.year, coalesce(nullif(trim(e.name), ''), 'Limicon ' || e.year) as name,
  e.starts_at as "startsAt", e.ends_at as "endsAt", e.start_time_zone as "startTimeZone", e.end_time_zone as "endTimeZone",
  e.live, e.live and e.year = (select max(year) from public.editions where live) as current,
  coalesce(e.ends_at <= now(), false) as ended
`;

export async function getLimiconEvent(db: Db, year: number): Promise<LimiconEvent | null> {
  const [row] = await db<LimiconEvent[]>`select ${db.unsafe(COLUMNS)} from public.editions e where e.year = ${year}`;
  return row ?? null;
}

/** Every event: those still to end, soonest first, and those over, latest first. */
export async function listLimiconEvents(db: Db): Promise<{ upcoming: LimiconEvent[]; past: LimiconEvent[] }> {
  const all = await db<LimiconEvent[]>`select ${db.unsafe(COLUMNS)} from public.editions e order by e.year`;
  return { upcoming: all.filter((e) => !e.ended), past: all.filter((e) => e.ended).reverse() };
}

/** The year an event is for: the one it starts in, where it starts. Null without a start. */
export function eventYear(v: Pick<EventDetails, "startsAt" | "startTimeZone">): number | null {
  return v.startsAt && v.startTimeZone ? Number(instantToZoned(v.startsAt, v.startTimeZone).date.slice(0, 4)) : null;
}

/** Adds an event for `year`, not live yet, or returns "taken" when that year has one. */
export async function createLimiconEvent(db: Db, year: number, details: EventDetails): Promise<"created" | "taken"> {
  const [row] = await db<{ id: string }[]>`
    insert into public.editions (year, live) values (${year}, false) on conflict (year) do nothing returning id
  `;
  if (!row) return "taken";
  await saveEventDetails(db, Number(row.id), details);
  return "created";
}

/** Moves an event that isn't live yet to another year, following its new start. A live one keeps its year. */
export async function moveToYear(db: Db, editionId: number, year: number): Promise<"moved" | "taken"> {
  const [taken] = await db`select 1 from public.editions where year = ${year} and id <> ${editionId}`;
  if (taken) return "taken";
  await db`update public.editions set year = ${year} where id = ${editionId} and not live`;
  return "moved";
}

/**
 * Makes an event the current one. "running" means the current event hasn't ended: switching would
 * close the Members area to its ticket holders. "earlier" means a later year is already live, so
 * this one couldn't become the current one.
 */
export async function makeEventLive(db: Db, editionId: number): Promise<"live" | "running" | "earlier"> {
  const [row] = await db<{ running: boolean; earlier: boolean }[]>`
    select coalesce(not coalesce(c.ends_at <= now(), false), false) and c.id is not null as running, coalesce(c.year > e.year, false) as earlier
    from public.editions e
    left join (select * from public.editions where live order by year desc limit 1) c on c.id <> e.id
    where e.id = ${editionId}
  `;
  if (row?.earlier) return "earlier";
  if (row?.running) return "running";
  await db`update public.editions set live = true where id = ${editionId}`;
  return "live";
}

export type EventGuest = { profileId: string; name: string | null; email: string | null; tier: string | null; status: "paid" | "comp"; paidCents: number; at: Date };

/** Everyone holding a ticket to an event, bought or comped, by name. */
export async function listEventGuests(db: Db, editionId: number): Promise<EventGuest[]> {
  return db<EventGuest[]>`
    select p.id as "profileId", nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, u.email,
           tt.name as tier, t.status, t.amount_paid_cents as "paidCents", t.created_at as at
    from public.tickets t
    join public.profiles p on p.id = t.profile_id
    left join auth.users u on u.id = p.id
    left join public.ticket_tiers tt on tt.id = t.tier_id
    where t.edition_id = ${editionId} and t.status in ('paid', 'comp')
    order by lower(p.first_name) nulls last, lower(p.last_name) nulls last, u.email
  `;
}

export type EventSession = { id: string; title: string; published: boolean; startsAt: Date | null; endsAt: Date | null; timeZone: string; hosts: string[]; rsvps: number };

/**
 * An event's sessions, drafts included, in the order they happen, undated ones last. `search`
 * keeps those with all of its words somewhere in their title, description or hosts' names.
 */
export async function listEventSessions(db: Db, editionId: number, search: string): Promise<EventSession[]> {
  const patterns = search.split(/\s+/).filter(Boolean).slice(0, 10).map((word) => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return db<EventSession[]>`
    select * from (
      select s.id, s.title, s.published, s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone",
             (select count(*) from public.session_rsvps r where r.session_id = s.id and r.status = 'registered')::int as rsvps,
             array(
               select coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email, 'Unknown')
               from public.session_hosts h join public.profiles p on p.id = h.profile_id left join auth.users u on u.id = p.id
               where h.session_id = s.id order by h.role = 'host' desc, p.first_name
             ) as hosts,
             s.description, s.created_at
      from public.sessions s where s.edition_id = ${editionId}
    ) found
    where concat_ws(' ', title, description, array_to_string(hosts, ' ')) ilike all(${patterns}::text[])
    order by "startsAt" nulls last, created_at
  `.then((rows) => rows.map(({ id, title, published, startsAt, endsAt, timeZone, hosts, rsvps }) => ({ id, title, published, startsAt, endsAt, timeZone, hosts, rsvps })));
}

export type TierRevenue = { tier: string | null; sold: number; revenueCents: number };
export type EventRevenue = { sold: number; revenueCents: number; comps: number; tiers: TierRevenue[] };

/**
 * Tickets bought for an event and what they took, in all and for each tier, before Stripe's fees.
 * Money is what paid orders took, as on the Overview, so refunds aren't in it. Comp tickets are
 * counted apart. Tiers nobody bought are listed too.
 */
export async function getEventRevenue(db: Db, editionId: number): Promise<EventRevenue> {
  const tiers = await db<TierRevenue[]>`
    with sold as (
      select tier_id, count(*)::int as n from public.tickets where edition_id = ${editionId} and status = 'paid' group by tier_id
    ), took as (
      select tier_id, sum(amount_cents)::int as cents from public.orders where edition_id = ${editionId} and status = 'paid' group by tier_id
    ), named as (
      select id, name, sort_order, price_cents from public.ticket_tiers where edition_id = ${editionId}
      union all
      -- Tickets and orders with no tier.
      select null, null, null, null where exists (select 1 from sold where tier_id is null) or exists (select 1 from took where tier_id is null)
    )
    select n.name as tier, coalesce(s.n, 0) as sold, coalesce(k.cents, 0) as "revenueCents"
    from named n
    left join sold s on s.tier_id is not distinct from n.id
    left join took k on k.tier_id is not distinct from n.id
    order by n.id is null, n.sort_order, n.price_cents, n.name
  `;
  const [{ comps }] = await db<[{ comps: number }]>`
    select count(*)::int as comps from public.tickets where edition_id = ${editionId} and status = 'comp'
  `;
  return {
    sold: tiers.reduce((sum, t) => sum + t.sold, 0),
    revenueCents: tiers.reduce((sum, t) => sum + t.revenueCents, 0),
    comps,
    tiers: [...tiers],
  };
}
