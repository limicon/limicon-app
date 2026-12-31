/**
 * Data access for the admin console. Routes under /admin pass `requireAdmin` first; functions
 * that need a particular permission say so, and their callers check it.
 */
import { ADMIN_ROLE, type AdminTeam } from "~/lib/admin-roles";
import { mayChangeTeams } from "~/lib/admin-roles.server";
import type { Db } from "~/lib/db.server";
import { scheduleLayoutCounts, type LayoutCounts } from "~/lib/schedule-layout.server";
import { uninviteOnTakeOff } from "~/lib/sessions.server";
import type { TakeOffImpact } from "~/lib/take-off";
import type { EditionSettings, MemberLink, TierValues } from "~/lib/admin-forms";

// --- Overview -------------------------------------------------------------------------------

/** The four headline numbers, for the whole edition or for the last 7 days. */
export type OverviewTotals = {
  ticketHolders: number;
  paid: number;
  comp: number;
  revenueCents: number;
  accounts: number;
  admins: number;
};

export type RecentBuyer = {
  orderId: number;
  profileId: string;
  name: string | null;
  email: string | null;
  tier: string | null;
  status: "paid" | "comp";
  amountCents: number;
  at: Date;
};

export type IncompleteOrder = {
  orderId: number;
  profileId: string;
  name: string | null;
  email: string | null;
  tier: string | null;
  amountCents: number;
  startedAt: Date;
};

/** A payment with no ticket yet: its payer hasn't connected an email, or already had a ticket. */
export type UnconnectedOrder = {
  orderId: number;
  name: string;
  /** The address they asked to connect, or else the one they gave Stripe. */
  email: string | null;
  tier: string | null;
  amountCents: number;
  paidAt: Date;
  /** The account that already had a ticket, so this payment is one to refund. */
  paidTwice: string | null;
};

export type Overview = {
  totals: OverviewTotals;
  thisWeek: OverviewTotals;
  /** Everyone whose order completed in the last 7 days, most recent first. */
  recentBuyers: RecentBuyer[];
  /** Checkouts started and not finished, newest first, for admins to follow up. */
  incomplete: IncompleteOrder[];
  /** Paid without a ticket to show for it, oldest first, for admins to help or refund. */
  unconnected: UnconnectedOrder[];
  /** Registrations (paid and comp) per week, oldest first, for the last 12 weeks. */
  weekly: { weekOf: string; tickets: number }[];
  sessions: { published: number; drafts: number; hosts: number };
  pendingInvitations: number;
};

/** The numbers for the console's front page, for one edition. */
export async function getOverview(sql: Db, editionId: number): Promise<Overview> {
  const totals = async (since: string | null) => {
    const after = since === null ? sql`true` : sql`created_at > now() - ${since}::interval`;
    const [row] = await sql<OverviewTotals[]>`
      select
        (select count(*) from public.tickets where edition_id = ${editionId} and status in ('paid', 'comp') and ${after})::int as "ticketHolders",
        (select count(*) from public.tickets where edition_id = ${editionId} and status = 'paid' and ${after})::int as paid,
        (select count(*) from public.tickets where edition_id = ${editionId} and status = 'comp' and ${after})::int as comp,
        (select coalesce(sum(amount_cents), 0) from public.orders
          where edition_id = ${editionId} and status = 'paid'
            and ${since === null ? sql`true` : sql`coalesce(completed_at, created_at) > now() - ${since}::interval`})::int as "revenueCents",
        (select count(*) from public.profiles where ${after})::int as accounts,
        (select count(distinct profile_id) from public.admin_permissions
          where ${since === null ? sql`true` : sql`granted_at > now() - ${since}::interval`})::int as admins
    `;
    return row!;
  };
  const [all, week, recentBuyers, incomplete, unconnected, weekly, [other]] = await Promise.all([
    totals(null),
    totals("7 days"),
    sql<(Omit<RecentBuyer, "orderId"> & { orderId: string })[]>`
      select o.id as "orderId", p.id as "profileId", nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name,
             u.email, tt.name as tier, o.status, o.amount_cents as "amountCents",
             coalesce(o.completed_at, o.created_at) as at
      from public.orders o
      join public.profiles p on p.id = o.buyer_id
      left join auth.users u on u.id = p.id
      left join public.ticket_tiers tt on tt.id = o.tier_id
      where o.edition_id = ${editionId} and o.status in ('paid', 'comp')
        and coalesce(o.completed_at, o.created_at) > now() - interval '7 days'
      order by at desc
    `,
    sql<(Omit<IncompleteOrder, "orderId"> & { orderId: string })[]>`
      select o.id as "orderId", p.id as "profileId", nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name,
             u.email, tt.name as tier, o.amount_cents as "amountCents", o.created_at as "startedAt"
      from public.orders o
      join public.profiles p on p.id = o.buyer_id
      left join auth.users u on u.id = p.id
      left join public.ticket_tiers tt on tt.id = o.tier_id
      where o.edition_id = ${editionId} and o.status = 'pending'
      order by o.created_at desc
    `,
    sql<(Omit<UnconnectedOrder, "orderId"> & { orderId: string })[]>`
      select o.id as "orderId", concat_ws(' ', g.first_name, g.last_name) as name, coalesce(g.email, g.payer_email) as email,
             tt.name as tier, o.amount_cents as "amountCents", o.completed_at as "paidAt", g.duplicate_for as "paidTwice"
      from public.orders o
      join public.guest_registrations g on g.id = o.guest_id
      left join public.ticket_tiers tt on tt.id = o.tier_id
      where o.edition_id = ${editionId} and o.status = 'paid'
      order by o.completed_at
    `,
    sql<Overview["weekly"]>`
      select to_char(week, 'YYYY-MM-DD') as "weekOf", count(t.id)::int as tickets
      from generate_series(
        date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week'
      ) as week
      left join public.tickets t
        on t.edition_id = ${editionId} and t.status in ('paid', 'comp')
        and date_trunc('week', t.created_at) = week
      group by week
      order by week
    `,
    sql<{ published: number; drafts: number; hosts: number; pendingInvitations: number }[]>`
      select
        (select count(*) from public.sessions where edition_id = ${editionId} and published)::int as published,
        (select count(*) from public.sessions where edition_id = ${editionId} and not published)::int as drafts,
        (select count(distinct h.profile_id) from public.session_hosts h
          join public.sessions s on s.id = h.session_id where s.edition_id = ${editionId})::int as hosts,
        (select count(distinct email) from public.admin_invitations)::int as "pendingInvitations"
    `,
  ]);
  const { pendingInvitations, ...sessions } = other!;
  return {
    totals: all,
    thisWeek: week,
    recentBuyers: recentBuyers.map((b) => ({ ...b, orderId: Number(b.orderId) })),
    incomplete: incomplete.map((o) => ({ ...o, orderId: Number(o.orderId) })),
    unconnected: unconnected.map((o) => ({ ...o, orderId: Number(o.orderId) })),
    weekly: [...weekly],
    sessions,
    pendingInvitations,
  };
}

/** An event's overview as a viewer may see it, for the front page and Limicon Events. */
export type OverviewPage = { overview: Overview; purchases: number; canSeeOrders: boolean; layouts: LayoutCounts };

/** Money and buyers' names need the `orders` privilege; everyone with a role sees the counts. */
export async function getOverviewPage(sql: Db, editionId: number, privileges: ReadonlySet<string>): Promise<OverviewPage> {
  const [overview, layouts] = await Promise.all([getOverview(sql, editionId), scheduleLayoutCounts(sql)]);
  const canSeeOrders = privileges.has("orders");
  const purchases = overview.recentBuyers.length;
  if (!canSeeOrders) {
    overview.recentBuyers = [];
    overview.incomplete = [];
    overview.unconnected = [];
    overview.totals.revenueCents = 0;
    overview.thisWeek.revenueCents = 0;
  }
  return { overview, purchases, canSeeOrders, layouts };
}

/**
 * Records that a payment nobody holds a ticket for was refunded in Stripe, which takes it off the
 * Overview's list. An order with a ticket isn't touched. Callers check the `orders` privilege.
 */
export async function markUnconnectedRefunded(sql: Db, orderId: number) {
  await sql`update public.orders set status = 'refunded' where id = ${orderId} and guest_id is not null and status = 'paid'`;
}

// --- Edition settings -----------------------------------------------------------------------

export async function getEditionSettings(sql: Db, editionId: number): Promise<EditionSettings> {
  const [row] = await sql<EditionSettings[]>`
    select registration_open as "registrationOpen", host_form_open as "hostFormOpen", analytics_on as "analyticsOn"
    from public.editions where id = ${editionId}
  `;
  return row!;
}

export async function updateEditionSettings(sql: Db, editionId: number, v: EditionSettings) {
  await sql`
    update public.editions set registration_open = ${v.registrationOpen}, host_form_open = ${v.hostFormOpen}, analytics_on = ${v.analyticsOn}
    where id = ${editionId}
  `;
}

/** The links members see for an edition (MEM-2), in order. */
export async function listMemberLinks(sql: Db, editionId: number): Promise<MemberLink[]> {
  return sql<MemberLink[]>`
    select label, url from public.edition_links where edition_id = ${editionId} order by sort_order, id
  `;
}

/** Replaces an edition's member links with `links`, in the order given. */
export async function saveMemberLinks(sql: Db, editionId: number, links: MemberLink[]) {
  await sql.begin(async (tx) => {
    await tx`delete from public.edition_links where edition_id = ${editionId}`;
    for (const [i, link] of links.entries()) {
      await tx`
        insert into public.edition_links (edition_id, label, url, sort_order)
        values (${editionId}, ${link.label}, ${link.url}, ${i})
      `;
    }
  });
}

export type Tier = TierValues & { id: number; tickets: number };

export async function listTiers(sql: Db, editionId: number): Promise<Tier[]> {
  const rows = await sql<(Omit<Tier, "id"> & { id: string })[]>`
    select tt.id, tt.name, tt.price_cents as "priceCents", tt.sort_order as "sortOrder",
           (select count(*) from public.tickets t where t.tier_id = tt.id)::int as tickets
    from public.ticket_tiers tt
    where tt.edition_id = ${editionId}
    order by tt.sort_order, tt.price_cents, tt.name
  `;
  return rows.map((row) => ({ ...row, id: Number(row.id) }));
}

/** Adds a tier, or returns "duplicate" when the edition already has one by that name. */
export async function addTier(sql: Db, editionId: number, v: TierValues): Promise<"added" | "duplicate"> {
  const rows = await sql`
    insert into public.ticket_tiers (edition_id, name, price_cents, sort_order)
    values (${editionId}, ${v.name}, ${v.priceCents}, ${v.sortOrder})
    on conflict (edition_id, name) do nothing
    returning id
  `;
  return rows.length ? "added" : "duplicate";
}

/** Changes a tier of this edition. Tickets already sold keep the amount they paid. */
export async function updateTier(sql: Db, editionId: number, tierId: number, v: TierValues): Promise<"saved" | "duplicate"> {
  try {
    // Its own transaction (a savepoint inside a form post's), so a duplicate name doesn't abort the caller's.
    await sql.begin((tx) => tx`
      update public.ticket_tiers set name = ${v.name}, price_cents = ${v.priceCents}, sort_order = ${v.sortOrder}
      where id = ${tierId} and edition_id = ${editionId}
    `);
    return "saved";
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return "duplicate";
    throw error;
  }
}

/** Removes a tier nobody holds a ticket in or has started buying. Returns false when tickets or orders name it. */
export async function deleteTier(sql: Db, editionId: number, tierId: number): Promise<boolean> {
  const rows = await sql`
    delete from public.ticket_tiers tt
    where tt.id = ${tierId} and tt.edition_id = ${editionId}
      and not exists (select 1 from public.tickets t where t.tier_id = tt.id)
      and not exists (select 1 from public.orders o where o.tier_id = tt.id)
    returning id
  `;
  return rows.length > 0;
}

// --- Sessions -------------------------------------------------------------------------------

export type AdminSession = {
  id: string;
  title: string;
  published: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  timeZone: string;
  hosts: string[];
  updatedAt: Date;
} & TakeOffImpact;

/** Every session in an edition, drafts included, soonest first and undated drafts last. */
export async function listAllSessions(sql: Db, editionId: number): Promise<AdminSession[]> {
  return sql<AdminSession[]>`
    select s.id, s.title, s.published,
           s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone",
           s.updated_at as "updatedAt",
           (select count(*) from public.session_rsvps r where r.session_id = s.id)::int as registered,
           coalesce(s.ends_at <= now(), false) as ended,
           coalesce(array(
             select coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email, 'Unknown')
             from public.session_hosts h
             join public.profiles p on p.id = h.profile_id
             left join auth.users u on u.id = p.id
             where h.session_id = s.id
             order by h.role = 'host' desc, p.first_name
           ), '{}') as hosts
    from public.sessions s
    where s.edition_id = ${editionId}
    order by s.starts_at asc nulls last, s.created_at asc
  `;
}

export type AdminSessionMeta = {
  hosts: { id: string; name: string; role: "host" | "co-host" }[];
  rsvps: number;
  createdAt: Date;
  updatedAt: Date;
};

/** What the console shows beside a session's editor: hosts and RSVPs. */
export async function getAdminSessionMeta(sql: Db, editionId: number, sessionId: string): Promise<AdminSessionMeta | null> {
  const [row] = await sql<AdminSessionMeta[]>`
    select s.created_at as "createdAt", s.updated_at as "updatedAt",
           coalesce((
             select json_agg(json_build_object(
               'id', p.id,
               'name', coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email, 'Unknown'),
               'role', h.role
             ) order by h.role = 'host' desc, p.first_name)
             from public.session_hosts h join public.profiles p on p.id = h.profile_id
             left join auth.users u on u.id = p.id
             where h.session_id = s.id
           ), '[]') as hosts,
           (select count(*) from public.session_rsvps r where r.session_id = s.id)::int as rsvps
    from public.sessions s
    where s.id = ${sessionId} and s.edition_id = ${editionId}
  `;
  return row ?? null;
}

/** Takes a session off the calendar (SES-4), clearing its RSVPs unless it has ended. Its hosts keep it as a draft. */
export async function unpublishSession(sql: Db, editionId: number, sessionId: string) {
  await sql.begin(async (tx) => {
    const db = tx as unknown as Db;
    const [own] = await db`select 1 from public.sessions where id = ${sessionId} and edition_id = ${editionId}`;
    if (!own) return;
    await uninviteOnTakeOff(db, sessionId);
    await db`update public.sessions set published = false, updated_at = now() where id = ${sessionId}`;
  });
}

// --- Tickets --------------------------------------------------------------------------------

export type CompResult = "issued" | "no-account" | "has-ticket" | "bad-tier";

/**
 * Gives the account with this email a comp ticket for the edition (REG-9). The person needs an
 * account first: anyone can make one by signing in once. An account nobody has confirmed doesn't
 * count, since anyone can start one for any address.
 */
export async function issueCompTicket(
  sql: Db,
  args: { editionId: number; email: string; tierId: number | null },
): Promise<CompResult> {
  const [user] = await sql<{ id: string }[]>`select id from auth.users where lower(email) = ${args.email} and email_confirmed_at is not null`;
  if (!user) return "no-account";
  if (args.tierId !== null) {
    const tiers = await sql`select 1 from public.ticket_tiers where id = ${args.tierId} and edition_id = ${args.editionId}`;
    if (!tiers.length) return "bad-tier";
  }
  // A comp is an order like a purchase, so it shows on the Orders page beside them.
  return sql.begin(async (tx) => {
    const held = await tx`
      select 1 from public.tickets where profile_id = ${user.id} and edition_id = ${args.editionId} and status <> 'refunded'
    `;
    if (held.length) return "has-ticket" as const;
    const [order] = await tx<{ id: string }[]>`
      insert into public.orders (edition_id, buyer_id, tier_id, status, completed_at)
      values (${args.editionId}, ${user.id}, ${args.tierId}, 'comp', now())
      returning id
    `;
    await tx`
      insert into public.tickets (profile_id, edition_id, tier_id, status, order_id)
      values (${user.id}, ${args.editionId}, ${args.tierId}, 'comp', ${order!.id})
    `;
    return "issued" as const;
  }) as Promise<CompResult>;
}

export type CompOutcome = "issued" | "invited" | "has-ticket" | "already-invited";

/**
 * Comp tickets for several addresses at once (REG-9). An address with an account gets its ticket
 * now; one without waits in `comp_invitations` and becomes a ticket when that address first
 * signs in. Returns what happened to each address, or "bad-tier".
 */
export async function issueCompTickets(
  sql: Db,
  args: { editionId: number; emails: string[]; tierId: number | null; invitedBy: string },
): Promise<{ email: string; outcome: CompOutcome }[] | "bad-tier"> {
  if (args.tierId !== null) {
    const tiers = await sql`select 1 from public.ticket_tiers where id = ${args.tierId} and edition_id = ${args.editionId}`;
    if (!tiers.length) return "bad-tier";
  }
  const results: { email: string; outcome: CompOutcome }[] = [];
  for (const email of args.emails) {
    const outcome = await issueCompTicket(sql, { editionId: args.editionId, email, tierId: args.tierId });
    if (outcome === "issued" || outcome === "has-ticket") {
      results.push({ email, outcome });
    } else {
      const rows = await sql`
        insert into public.comp_invitations (email, edition_id, tier_id, invited_by)
        values (${email}, ${args.editionId}, ${args.tierId}, ${args.invitedBy})
        on conflict do nothing
        returning email
      `;
      results.push({ email, outcome: rows.length ? "invited" : "already-invited" });
    }
  }
  return results;
}

export type CompInvitation = { email: string; tier: string | null; invitedBy: string | null; invitedAt: Date };

/** Comp tickets waiting for their address's first sign-in, newest first. */
export async function listCompInvitations(sql: Db, editionId: number): Promise<CompInvitation[]> {
  return sql<CompInvitation[]>`
    select i.email, tt.name as tier,
           coalesce(nullif(trim(concat_ws(' ', g.first_name, g.last_name)), ''), gu.email) as "invitedBy",
           i.invited_at as "invitedAt"
    from public.comp_invitations i
    left join public.ticket_tiers tt on tt.id = i.tier_id
    left join public.profiles g on g.id = i.invited_by
    left join auth.users gu on gu.id = g.id
    where i.edition_id = ${editionId}
    order by i.invited_at desc, i.email
  `;
}

export async function cancelCompInvitation(sql: Db, editionId: number, email: string) {
  await sql`delete from public.comp_invitations where edition_id = ${editionId} and email = ${email}`;
}

/** Takes back a comp ticket. Paid tickets are refunded through Stripe instead (REG-8). */
export async function removeCompTicket(sql: Db, editionId: number, ticketId: number) {
  const rows = await sql<{ orderId: string | null }[]>`
    delete from public.tickets where id = ${ticketId} and edition_id = ${editionId} and status = 'comp'
    returning order_id as "orderId"
  `;
  // Its order goes too, once no ticket is left on it.
  const orderId = rows[0]?.orderId;
  if (orderId) {
    await sql`
      delete from public.orders o where o.id = ${orderId} and o.status = 'comp'
        and not exists (select 1 from public.tickets t where t.order_id = o.id)
    `;
  }
  return rows.length > 0;
}

// --- Team -----------------------------------------------------------------------------------

export type TeamMember = {
  profileId: string;
  name: string | null;
  email: string | null;
  permissions: { permission: string; teams: AdminTeam[]; grantedBy: string | null; grantedAt: Date }[];
};

export type Invitation = { email: string; permission: string; teams: AdminTeam[]; invitedBy: string | null; invitedAt: Date };

/** Everyone holding an admin permission, and invitations waiting for someone's first sign-in. */
export async function listTeam(sql: Db): Promise<{ members: TeamMember[]; invitations: Invitation[] }> {
  const members = await sql<TeamMember[]>`
    select p.id as "profileId", nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, u.email,
           json_agg(json_build_object(
             'permission', a.permission,
             'teams', a.teams,
             'grantedBy', coalesce(nullif(trim(concat_ws(' ', g.first_name, g.last_name)), ''), gu.email),
             'grantedAt', a.granted_at
           ) order by a.permission) as permissions
    from public.admin_permissions a
    join public.profiles p on p.id = a.profile_id
    left join auth.users u on u.id = p.id
    left join public.profiles g on g.id = a.granted_by
    left join auth.users gu on gu.id = g.id
    group by p.id, u.email
    order by p.first_name nulls last, u.email
  `;
  const invitations = await sql<Invitation[]>`
    select i.email, i.permission, i.teams,
           coalesce(nullif(trim(concat_ws(' ', g.first_name, g.last_name)), ''), gu.email) as "invitedBy",
           i.invited_at as "invitedAt"
    from public.admin_invitations i
    left join public.profiles g on g.id = i.invited_by
    left join auth.users gu on gu.id = g.id
    order by i.invited_at desc
  `;
  return {
    members: members.map((m) => ({
      ...m,
      permissions: m.permissions.map((p) => ({ ...p, grantedAt: new Date(p.grantedAt) })),
    })),
    invitations: [...invitations],
  };
}

/**
 * Gives a role by email (AUTH-5): straight away when the address has a confirmed account,
 * otherwise as an invitation that the first sign-in with that address turns into the role.
 * A deactivated account can't be given one. `permission` names the role, and `teams` the teams
 * of an Admin; someone who already has the role, or an invitation to it, is put on any of them
 * they aren't on ("teams"). Callers check the inviter is an admin.
 */
export async function inviteAdmin(
  sql: Db,
  args: { email: string; permission: string; invitedBy: string; teams?: AdminTeam[] },
): Promise<"granted" | "invited" | "already" | "teams" | "deactivated" | "organizing-only"> {
  const teams = args.permission === ADMIN_ROLE ? (args.teams ?? []) : [];
  // Adding here never takes anyone off a team, so only adding to one is checked.
  if (!(await mayChangeTeams(sql, args.invitedBy, [], teams))) return "organizing-only";
  const [user] = await sql<{ id: string }[]>`select id from auth.users where lower(email) = ${args.email} and email_confirmed_at is not null`;
  if (user) {
    // Locked until the form post ends, so a deactivation can't slip in before the role is given.
    const [active] = await sql`select 1 from public.profiles where id = ${user.id} and deactivated_at is null for no key update`;
    if (!active) return "deactivated";
    const rows = await sql`
      insert into public.admin_permissions (profile_id, permission, granted_by, teams)
      values (${user.id}, ${args.permission}, ${args.invitedBy}, ${teams}::text[])
      on conflict do nothing
      returning profile_id
    `;
    if (rows.length) return "granted";
    const joined = await sql`
      update public.admin_permissions set teams = array(select distinct unnest(teams || ${teams}::text[]) order by 1)
      where profile_id = ${user.id} and permission = ${args.permission} and not ${teams}::text[] <@ teams returning 1
    `;
    return joined.length ? "teams" : "already";
  }
  const rows = await sql`
    insert into public.admin_invitations (email, permission, invited_by, teams)
    values (${args.email}, ${args.permission}, ${args.invitedBy}, ${teams}::text[])
    on conflict do nothing
    returning email
  `;
  if (rows.length) return "invited";
  const joined = await sql`
    update public.admin_invitations set teams = array(select distinct unnest(teams || ${teams}::text[]) order by 1)
    where email = ${args.email} and permission = ${args.permission} and not ${teams}::text[] <@ teams returning 1
  `;
  return joined.length ? "teams" : "already";
}

export async function cancelInvitation(sql: Db, email: string, permission: string) {
  await sql`delete from public.admin_invitations where email = ${email} and permission = ${permission}`;
}
