/**
 * The funnels behind the Insights pages (docs/feature-analytics.md → Funnels and measures): who has
 * reached which step, from the tables that already say so and, where nothing else does, from recorded
 * events. Rows of people stay in here: callers get counts.
 */
import type { EventProps } from "~/lib/analytics";
import type { Db } from "~/lib/db.server";
import {
  buildFunnel, funnelFromTotals, funnelTotals, GROUP_MIN, KEEP_DAYS,
  type Funnel, type FunnelPerson, type FunnelStep, type InsightFilters,
} from "~/lib/insights";

const DAY = 86_400_000;

export const FUNNELS = {
  registration: [
    { key: "account", label: "Has an account", days: 7, counts: "An account made since the last Limicon ended, or an older one that has done something towards this ticket. Asking for a sign-in email can be enough to make one. Accounts made on Liminal Calendar count too." },
    { key: "signed_in", label: "Signed in", days: 7, counts: "Has signed in at least once." },
    { key: "answers", label: "Saved their answers", days: 7, counts: "Has saved at least one answer on this edition's registration form." },
    { key: "checkout", label: "Started checkout", days: 7, counts: "Went on to pay. Starting again counts once." },
    { key: "ticket", label: "Has a ticket", days: 7, counts: "Paid for a ticket, even if it was refunded later." },
    { key: "opened", label: "Opened the Members area", days: 7, event: true, counts: "Opened any page of the Members area since recording began." },
  ],
  hosting: [
    { key: "opened", label: "Opened Host a session", days: 14, event: true, counts: "Opened the page, or accepted the guidelines on it." },
    { key: "accepted", label: "Accepted the guidelines", days: 14, counts: "Accepted this edition's hosting guidelines." },
    { key: "saved", label: "Saved a session", days: 14, counts: "Saved at least one session, as a draft or published. A repeating session is one session." },
    { key: "published", label: "Published one", days: 14, counts: "Put at least one session on the calendar. They're in progress until their session starts." },
    { key: "linked", label: "Had a meeting link when it started", days: 14, counts: "At least one of their sessions started with a meeting link. In-person sessions don't need one." },
    { key: "feedback", label: "Sent Host Feedback", days: 14, counts: "Sent the form for at least one of their sessions." },
  ],
  attending: [
    { key: "schedule", label: "Opened the schedule", days: 7, event: true, counts: "Ticket holders who opened the schedule." },
    { key: "session", label: "Opened a session's page", days: 7, event: true, counts: "Opened the page of at least one session." },
    { key: "joined", label: "Followed a Join link", days: 7, counts: "Followed at least one session's Join link. People their host ticked off, hosts, and in-person sessions aren't in this." },
    { key: "harvest", label: "Sent a Session Harvest", days: 7, counts: "Sent the form for at least one session." },
  ],
} as const satisfies Record<string, readonly FunnelStep[]>;
export type FunnelKey = keyof typeof FUNNELS;

type Row = FunnelPerson & { team: boolean; entered: Date | null; comped?: boolean };
/** `since` is when recording began, or null if nothing is recorded. */
type Edition = { id: number; since: Date | null; now: Date };

const after = (date: Date | null, days: number) => date && new Date(date.getTime() + days * DAY);
const isTeam = (sql: Db) => sql`exists (select 1 from public.admin_permissions a where a.profile_id = p.id)`;

async function registrationPeople(sql: Db, { id, since }: Edition): Promise<Row[]> {
  const rows = await sql<{
    account: Date; signedIn: Date | null; answers: Date | null; checkout: Date | null; ticket: Date | null; opened: Date | null;
    comped: boolean; team: boolean; counted: boolean; isNew: boolean; compedAt: Date | null;
  }[]>`
    with edition as (
      select ((select max(b.ends_on) + 1 from public.editions b where b.year < e.year)::timestamp at time zone 'America/Toronto') as opens,
             ((e.ends_on + 1)::timestamp at time zone 'America/Toronto') as closes
      from public.editions e where e.id = ${id}
    ), answers as (
      select profile_id, min(answered_at) as at from public.registration_answers where edition_id = ${id} group by 1
    ), checkouts as (
      -- Starting again reuses the order and moves its created_at, so the log has the first start.
      select buyer_id, min(at) as at from (
        select (l.new_row->>'buyer_id')::uuid as buyer_id, l.at from public.change_log l
        where l.table_name = 'orders' and l.action in ('insert', 'update') and l.new_row->>'edition_id' = ${String(id)} and l.new_row->>'status' = 'pending'
        union all
        select o.buyer_id, o.created_at from public.orders o where o.edition_id = ${id} and o.status <> 'comp'
      ) starts group by 1
    ), held as (
      select profile_id, min(created_at) filter (where status <> 'comp') as at, min(created_at) filter (where status = 'comp') as comped_at
      from public.tickets where edition_id = ${id} group by 1
    ), opened as (
      select profile_id, min(at) as at from public.analytics_events
      where edition_id = ${id} and name = 'page_viewed' and profile_id is not null and (route = '/members' or route like '/members/%') group by 1
    )
    select p.created_at as account, case when u.last_sign_in_at is not null then coalesce(u.email_confirmed_at, u.last_sign_in_at) end as "signedIn",
           a.at as answers, c.at as checkout, h.at as ticket, o.at as opened, h.comped_at is not null as comped, h.comped_at as "compedAt",
           ${isTeam(sql)} as team, p.count_visits as counted, new.is_new as "isNew"
    from public.profiles p
    join auth.users u on u.id = p.id
    cross join edition e
    cross join lateral (select (e.opens is null or p.created_at >= e.opens) and (e.closes is null or p.created_at < e.closes) as is_new) new
    left join answers a on a.profile_id = p.id
    left join checkouts c on c.buyer_id = p.id
    left join held h on h.profile_id = p.id
    left join opened o on o.profile_id = p.id
    where new.is_new or a.at is not null or c.at is not null or h.profile_id is not null
  `;
  return rows.map((r) => {
    const activity = [r.answers, r.checkout, r.ticket, r.compedAt].filter((d) => d !== null).map(Number);
    return {
      at: [r.account, r.signedIn, r.answers, r.checkout, r.ticket, r.opened],
      // Whoever turned off being counted, or whose week was over before counting began, may well have come in.
      unknownLast: !r.counted || (r.ticket !== null && since !== null && after(r.ticket, 7)! < since),
      entered: r.isNew ? r.account : new Date(Math.min(...activity)),
      team: r.team, comped: r.comped,
    };
  });
}

async function hostingPeople(sql: Db, { id, since, now }: Edition): Promise<Row[]> {
  const rows = await sql<{
    opened: Date | null; accepted: Date | null; saved: Date | null; published: Date | null; linked: Date | null; linkedEnds: Date | null;
    nextStart: Date | null; lastStart: Date | null; feedback: Date | null; team: boolean;
  }[]>`
    with own as (
      select s.id, s.created_by, s.created_at, s.starts_at, s.ends_at, s.published, s.meeting_link, 'in_person' = any (s.session_types) as in_person
      from public.sessions s where s.edition_id = ${id} and s.created_by is not null
      union all
      -- A deleted session was still saved, and maybe published, but it won't start.
      select (l.old_row->>'id')::uuid, (l.old_row->>'created_by')::uuid, (l.old_row->>'created_at')::timestamptz, null, null, false, null, false
      from public.change_log l
      where l.table_name = 'sessions' and l.action = 'delete' and l.restored_at is null
        and l.old_row->>'edition_id' = ${String(id)} and l.old_row->>'created_by' is not null
    ), known as (
      select own.*, coalesce(
               (select min(l.at) from public.change_log l where l.table_name = 'sessions' and l.row_id = own.id::text and l.new_row->>'published' = 'true'),
               case when own.published then own.created_at end
             ) as published_at,
             own.published and own.starts_at <= ${now} and (own.in_person or case when last.found then last.link is not null else own.meeting_link is not null end) as linked
      from own
      left join lateral (
        select true as found, l.new_row->>'meeting_link' as link from public.change_log l
        where l.table_name = 'sessions' and l.row_id = own.id::text and l.action <> 'delete' and l.at < own.starts_at
        order by l.id desc limit 1
      ) last on true
    ), hosts as (
      select created_by as profile_id, min(created_at) as saved, min(published_at) as published,
             min(starts_at) filter (where linked) as linked, min(ends_at) filter (where linked) as linked_ends,
             max(starts_at) filter (where published and starts_at > ${now}) as next_start,
             max(starts_at) filter (where published and starts_at <= ${now}) as last_start
      from known group by 1
    ), feedback as (
      select f.profile_id, min(f.submitted_at) as at from public.host_feedback f
      join public.sessions s on s.id = f.session_id and s.created_by = f.profile_id
      where s.edition_id = ${id} group by 1
    ), opened as (
      select profile_id, min(at) as at from public.analytics_events
      where edition_id = ${id} and name = 'page_viewed' and route = '/members/host' and profile_id is not null group by 1
    )
    select least(o.at, g.accepted_at) as opened, g.accepted_at as accepted, h.saved, h.published, h.linked, h.linked_ends as "linkedEnds",
           h.next_start as "nextStart", h.last_start as "lastStart", f.at as feedback, ${isTeam(sql)} as team
    from public.profiles p
    left join public.host_guideline_acceptances g on g.profile_id = p.id and g.edition_id = ${id}
    left join hosts h on h.profile_id = p.id
    left join feedback f on f.profile_id = p.id
    left join opened o on o.profile_id = p.id
    where g.profile_id is not null or h.profile_id is not null or o.profile_id is not null
  `;
  return rows.map((r) => ({
    at: [r.opened, r.accepted, r.saved, r.published, r.linked, r.feedback],
    until: [null, null, null, r.nextStart ?? r.lastStart, after(r.linkedEnds, 14), null],
    entered: (since && r.opened) ?? r.accepted ?? r.saved,
    team: r.team,
  }));
}

async function attendingPeople(sql: Db, { id, since }: Edition): Promise<Row[]> {
  const rows = await sql<{
    schedule: Date | null; session: Date | null; joined: Date | null; joinedEnds: Date | null; harvest: Date | null; closes: Date | null; team: boolean;
  }[]>`
    with seen as (
      select profile_id, min(at) filter (where route = '/members/schedule') as schedule,
             min(at) filter (where route = '/members/schedule/:sessionId') as session
      from public.analytics_events
      where edition_id = ${id} and name = 'page_viewed' and profile_id is not null and route in ('/members/schedule', '/members/schedule/:sessionId') group by 1
    ), joined as (
      select distinct on (a.profile_id) a.profile_id, a.joined_at, s.ends_at from public.session_attendance a
      join public.sessions s on s.id = a.session_id
      where s.edition_id = ${id} and a.marked_by is null order by a.profile_id, a.joined_at
    ), harvests as (
      select v.profile_id, min(v.submitted_at) as at from public.session_harvests v
      join public.sessions s on s.id = v.session_id where s.edition_id = ${id} group by 1
    )
    select n.schedule, n.session, j.joined_at as joined, j.ends_at as "joinedEnds", v.at as harvest,
           -- A week after the last day.
           (select (e.ends_on + 8)::timestamp at time zone 'America/Toronto' from public.editions e where e.id = ${id}) as closes,
           ${isTeam(sql)} as team
    from public.profiles p
    left join seen n on n.profile_id = p.id
    left join joined j on j.profile_id = p.id
    left join harvests v on v.profile_id = p.id
    where exists (select 1 from public.tickets t where t.profile_id = p.id and t.edition_id = ${id} and t.status in ('paid', 'comp'))
      and (n.profile_id is not null or j.profile_id is not null or v.profile_id is not null)
  `;
  return rows.map((r) => ({
    at: [r.schedule, r.session, r.joined, r.harvest],
    until: [r.closes, r.closes, after(r.joinedEnds, 7), null],
    entered: (since && (r.schedule ?? r.session)) ?? r.joined ?? r.harvest,
    team: r.team,
  }));
}

const PEOPLE: Record<FunnelKey, (sql: Db, edition: Edition) => Promise<Row[]>> = {
  registration: registrationPeople,
  hosting: hostingPeople,
  attending: attendingPeople,
};

export type Recording = {
  /** When this edition's first event was recorded, or null if none has been. */
  since: Date | null;
  /** The edition is past the date its events are deleted, so only its totals are left. */
  over: boolean;
};

/** Whether and since when an edition's events are recorded, and whether they've been deleted. */
export async function getRecording(sql: Db, editionId: number, now = new Date()): Promise<Recording> {
  const [row] = await sql<Recording[]>`
    select (select min(at) from public.analytics_events where edition_id = ${editionId}) as since,
           coalesce(ends_on + ${KEEP_DAYS}::int < (${now}::timestamptz at time zone 'America/Toronto')::date, false) as over
    from public.editions where id = ${editionId}
  `;
  return row ?? { since: null, over: false };
}

export type FunnelResult = {
  funnel: Funnel;
  /** People given a ticket without checkout, who aren't in the registration funnel. */
  comped: number;
  /** Counted from the totals kept once an edition's events are deleted. */
  stored: boolean;
};

const inRange = (at: Date | null, { from, to }: Pick<InsightFilters, "from" | "to">) =>
  (!from && !to) || (at !== null && (!from || at >= from) && (!to || at < to));

function count(key: FunnelKey, rows: Row[], now: Date, recorded: boolean) {
  return {
    funnel: buildFunnel(FUNNELS[key], rows.filter((r) => !r.comped), { now, recorded }),
    comped: rows.filter((r) => r.comped).length,
  };
}

/** A funnel's counts, for the people who entered it on the filters' dates. */
export async function getFunnel(sql: Db, key: FunnelKey, editionId: number, filters: Pick<InsightFilters, "from" | "to" | "team">, recording: Recording, now = new Date()): Promise<FunnelResult> {
  if (recording.over && !filters.from && !filters.to) {
    const kept = await sql<{ dimension: string; people: number }[]>`
      select dimension, sum(people)::int as people from public.analytics_totals
      where edition_id = ${editionId} and period = 'edition' and name = ${`funnel_${key}`} and (${filters.team} or not team) group by 1
    `;
    if (kept.length) {
      const people = new Map(kept.map((row) => [row.dimension, row.people]));
      return { funnel: funnelFromTotals(FUNNELS[key], people), comped: people.get("comped") ?? 0, stored: true };
    }
  }
  const since = recording.over ? null : recording.since;
  const rows = await PEOPLE[key](sql, { id: editionId, since, now });
  return { ...count(key, rows.filter((r) => (filters.team || !r.team) && inRange(r.entered, filters)), now, since !== null), stored: false };
}

/**
 * Keeps each funnel's people, by step and outcome, in `analytics_totals`, since the steps that need
 * events can't be worked out once those are deleted. Replaces what was kept before. Members and the
 * team are counted apart, and nobody is in both, so the two can be added.
 */
export async function storeFunnelTotals(sql: Db, edition: { id: number; year: number }, now: Date) {
  const { since } = await getRecording(sql, edition.id, now);
  await sql`delete from public.analytics_totals where edition_id = ${edition.id} and period = 'edition' and name = any (${Object.keys(FUNNELS).map((key) => `funnel_${key}`)}::text[])`;
  for (const key of Object.keys(FUNNELS) as FunnelKey[]) {
    const rows = await PEOPLE[key](sql, { id: edition.id, since, now });
    for (const team of [false, true]) {
      const { funnel, comped } = count(key, rows.filter((r) => r.team === team), now, since !== null);
      const totals = [...funnelTotals(funnel), ...(key === "registration" ? [{ dimension: "comped", people: comped }] : [])];
      await sql`
        insert into public.analytics_totals (edition_id, period, starts_on, name, dimension, team, events, people)
        select ${edition.id}, 'edition', make_date(${edition.year}::int, 1, 1), ${`funnel_${key}`}, t.dimension, ${team}, t.people, t.people
        from jsonb_to_recordset(${sql.json(totals)}) as t (dimension text, people integer)
      `;
    }
  }
}

/** Whether an edition's funnels have been kept. */
export async function hasFunnelTotals(sql: Db, editionId: number): Promise<boolean> {
  const rows = await sql`select 1 from public.analytics_totals where edition_id = ${editionId} and period = 'edition' and name = 'funnel_registration' limit 1`;
  return rows.length > 0;
}

// --- What we know about a step -----------------------------------------------------------------

/** Events of the filters' people and dates. `e` is the event row. Events without an identity can't say whether they're the team's, so they count. */
const within = (sql: Db, editionId: number, f: InsightFilters) => sql`
  e.edition_id = ${editionId} and (${f.from}::timestamptz is null or e.at >= ${f.from}) and (${f.to}::timestamptz is null or e.at < ${f.to})
  and (${f.team} or e.profile_id is null or not exists (select 1 from public.admin_permissions a where a.profile_id = e.profile_id))
`;

export type RefusedFields = { fields: { field: string; people: number }[]; hidden: number };

/** The fields a form was refused for, most people first. Fields that stopped only a few people are just counted. */
export async function getRefusedFields(sql: Db, editionId: number, form: EventProps["form_rejected"]["form"], filters: InsightFilters): Promise<RefusedFields> {
  const rows = await sql<{ field: string; people: number }[]>`
    select f as field, count(distinct e.profile_id)::int as people
    from public.analytics_events e cross join lateral jsonb_array_elements_text(e.props->'fields') f
    where ${within(sql, editionId, filters)} and e.name = 'form_rejected' and e.props->>'form' = ${form} and e.profile_id is not null
    group by 1 order by 2 desc, 1
  `;
  const fields = rows.filter((row) => row.people >= GROUP_MIN);
  return { fields, hidden: rows.length - fields.length };
}

export type BeforeAccount = {
  ticketsPage: number; askedByEmail: number; askedByGoogle: number; askRefused: number; failedNoCode: number; failedRejected: number;
  arrivals: number; accounts: number; checkoutsCancelled: number; checkoutsFailed: number;
};

/** What happens around signing in and paying, as totals rather than people (docs/feature-analytics.md → From visitor to account). */
export async function getRegistrationTotals(sql: Db, editionId: number, filters: InsightFilters, since: Date): Promise<BeforeAccount> {
  const from = filters.from && filters.from > since ? filters.from : since;
  const [row] = await sql<BeforeAccount[]>`
    select count(*) filter (where e.name = 'page_viewed' and e.route = '/tickets')::int as "ticketsPage",
           count(*) filter (where e.name = 'sign_in_requested' and e.props->>'ok' = 'true' and e.props->>'method' = 'email')::int as "askedByEmail",
           count(*) filter (where e.name = 'sign_in_requested' and e.props->>'ok' = 'true' and e.props->>'method' = 'google')::int as "askedByGoogle",
           count(*) filter (where e.name = 'sign_in_requested' and e.props->>'ok' = 'false')::int as "askRefused",
           count(*) filter (where e.name = 'sign_in_failed' and e.props->>'reason' = 'no_code')::int as "failedNoCode",
           count(*) filter (where e.name = 'sign_in_failed' and e.props->>'reason' = 'rejected')::int as "failedRejected",
           count(*) filter (where e.name = 'page_viewed' and not e.signed_in and e.route not like '/members/%' and e.route <> '/members'
                              and e.props->>'from' is distinct from 'limicon')::int as arrivals,
           count(*) filter (where e.name = 'checkout_cancelled')::int as "checkoutsCancelled",
           count(*) filter (where e.name = 'checkout_failed')::int as "checkoutsFailed",
           (select count(*) from public.profiles p join auth.users u on u.id = p.id
             where u.last_sign_in_at is not null and p.created_at >= ${from} and (${filters.to}::timestamptz is null or p.created_at < ${filters.to})
               and (${filters.team} or not ${isTeam(sql)}))::int as accounts
    from public.analytics_events e where ${within(sql, editionId, filters)}
  `;
  return row!;
}

export type HostingHelp = { oldDrafts: number; withoutLink: { id: string; title: string; startsAt: Date }[] };

/** Drafts nobody has touched for 14 days, and sessions starting within 48 hours without a meeting link, by name so the team can help. */
export async function getHostingHelp(sql: Db, editionId: number, now = new Date()): Promise<HostingHelp> {
  const [[drafts], withoutLink] = await Promise.all([
    sql<{ count: number }[]>`
      select count(distinct coalesce(series_id, id))::int as count from public.sessions
      where edition_id = ${editionId} and not published and updated_at < ${now}::timestamptz - interval '14 days'
    `,
    sql<HostingHelp["withoutLink"]>`
      select id, title, starts_at as "startsAt" from public.sessions
      where edition_id = ${editionId} and published and meeting_link is null and not 'in_person' = any (session_types)
        and starts_at > ${now} and starts_at <= ${now}::timestamptz + interval '48 hours'
      order by starts_at, title
    `,
  ]);
  return { oldDrafts: drafts!.count, withoutLink: [...withoutLink] };
}

export type AttendingHelp = { emptySearches: number; refusedByFull: number };

/** Schedule searches that found nothing, and RSVPs a full session refused, as totals. */
export async function getAttendingHelp(sql: Db, editionId: number, filters: InsightFilters): Promise<AttendingHelp> {
  const [row] = await sql<AttendingHelp[]>`
    select count(*) filter (where e.name = 'search_empty' and e.props->>'where' = 'schedule')::int as "emptySearches",
           count(*) filter (where e.name = 'rsvp_refused')::int as "refusedByFull"
    from public.analytics_events e where ${within(sql, editionId, filters)}
  `;
  return row!;
}
