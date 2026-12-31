/**
 * Registering without an account (docs/feature-tickets.md → Registration flow). Limicon asks for an
 * email only after payment, so until then a person's answers and order belong to their browser, which
 * holds the registration's secret in a cookie. Verifying an email moves everything to that account.
 */
import { giveTicket } from "~/lib/checkout.server";
import type { Db } from "~/lib/db.server";
import { discountedPrice } from "~/lib/discount-codes";
import { findUsableCode } from "~/lib/discount-codes.server";
import {
  blankRegistration, isAnswered,
  type RegistrationField, type RegistrationInput, type RegistrationProgress, type RegistrationValues,
} from "~/lib/registration-form";
import { isRegistrationOpen } from "~/lib/registration.server";

const COOKIE = "limicon-registration";
const KEEP_DAYS = 30;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A registration's secret, from a link or a cookie, if it could be one. */
export const guestSecret = (value: string | null | undefined) => (value && UUID.test(value) ? value : null);

export function readGuestCookie(header: string | null): string | null {
  return guestSecret(header?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1));
}

/** The Set-Cookie that remembers a registration in this browser, or with null forgets it. */
export function guestCookie(secret: string | null): string {
  return `${COOKIE}=${secret ?? ""}; Path=/; Max-Age=${secret ? KEEP_DAYS * 86_400 : 0}; HttpOnly; Secure; SameSite=Lax`;
}

type Answers = Record<string, { answer: string; at: string }>;

export type Guest = {
  id: string;
  secret: string;
  firstName: string;
  lastName: string;
  answers: Answers;
  progress: RegistrationProgress;
  /** The address they last asked to connect. */
  email: string | null;
  /** Only verifying an email is left: they've "paid", or chose Complete registration with nothing to pay ("free"). */
  finished: "paid" | "free" | null;
};

/** Orders with only an email left to verify: paid, or waiting with nothing to pay. */
const finishedOrder = (sql: Db) => sql`(o.status = 'paid' or (o.status = 'pending' and o.amount_cents = 0))`;

/** This browser's registration for the edition, or null when it has none left to finish. */
export async function getGuest(sql: Db, secret: string | null, editionId: number): Promise<Guest | null> {
  if (!secret) return null;
  const [row] = await sql<(Omit<Guest, "progress" | "finished"> & { tierId: string | null; questionsSaved: boolean; status: string | null })[]>`
    select g.id, g.secret, g.first_name as "firstName", g.last_name as "lastName", g.answers, g.email,
           g.tier_id as "tierId", g.questions_saved_at is not null as "questionsSaved",
           (select o.status from public.orders o where o.guest_id = g.id and ${finishedOrder(sql)} order by o.status limit 1) as status
    from public.guest_registrations g
    where g.secret = ${secret} and g.edition_id = ${editionId} and g.duplicate_for is null and g.first_name <> ''
  `;
  if (!row) return null;
  const { tierId, questionsSaved, status, ...guest } = row;
  return {
    ...guest,
    progress: { tierId: tierId === null ? null : Number(tierId), questionsSaved },
    finished: status === null ? null : status === "paid" ? "paid" : "free",
  };
}

/** What they've saved, as the form shows it. */
export function guestInput(guest: Guest | null, fields: RegistrationField[]): RegistrationInput {
  const input = blankRegistration(fields);
  if (!guest) return input;
  for (const f of fields) {
    const saved = guest.answers[f.key]?.answer;
    if (isAnswered(f.kind) && saved !== undefined) input.answers[f.key] = f.kind === "checkbox" ? true : saved;
  }
  return { ...input, firstName: guest.firstName, lastName: guest.lastName };
}

/** Changes that go with a page's answers. */
export type GuestStep = { tierId?: number | null; questionsSaved?: true };

/**
 * Saves a checked page of the form, starting the registration if there's none yet, and returns its
 * secret. As with accounts, other pages' answers stay, and an answer keeps the time it was first given.
 */
export async function saveGuest(
  sql: Db,
  args: { guest: Guest | null; editionId: number; values: RegistrationValues; fields: RegistrationField[] } & GuestStep,
): Promise<string> {
  const { guest, editionId, values, fields } = args;
  const at = new Date().toISOString();
  const answers: Answers = { ...guest?.answers };
  for (const f of fields) {
    if (!isAnswered(f.kind)) continue;
    const answer = values.checked.includes(f.key) ? "yes" : values.answers[f.key];
    if (answer === undefined) delete answers[f.key];
    else answers[f.key] = { answer, at: answers[f.key]?.at ?? at };
  }
  const tierId = args.tierId === undefined ? (guest?.progress.tierId ?? null) : args.tierId;
  if (!guest) {
    const [row] = await sql<{ secret: string }[]>`
      insert into public.guest_registrations (edition_id, first_name, last_name, answers, tier_id)
      values (${editionId}, ${values.firstName}, ${values.lastName}, ${sql.json(answers)}, ${tierId})
      returning secret
    `;
    return row!.secret;
  }
  await sql`
    update public.guest_registrations
    set first_name = ${values.firstName}, last_name = ${values.lastName}, answers = ${sql.json(answers)}, tier_id = ${tierId},
        questions_saved_at = case when ${args.questionsSaved ?? false} then coalesce(questions_saved_at, now()) else questions_saved_at end,
        updated_at = now()
    where id = ${guest.id}
  `;
  // Another ticket may have a price: they choose Complete registration, or pay, again.
  if (args.tierId !== undefined) await sql`delete from public.orders where guest_id = ${guest.id} and status = 'pending' and amount_cents = 0`;
  return guest.secret;
}

/** Remembers which address they asked to connect, so verifying it from any device finds this registration. */
export async function setGuestEmail(sql: Db, guestId: string, email: string) {
  await sql`update public.guest_registrations set email = ${email}, google_at = null, updated_at = now() where id = ${guestId}`;
}

/** Remembers that this browser went to Google to connect, which only then says the address. */
export async function startGuestGoogle(sql: Db, guestId: string) {
  await sql`update public.guest_registrations set google_at = now(), updated_at = now() where id = ${guestId}`;
}

/** The secret of the registration a payment page was opened for, for a browser that lost its cookie while paying. */
export async function secretForCheckout(sql: Db, sessionId: string): Promise<string | null> {
  const [row] = await sql<{ secret: string }[]>`
    select g.secret from public.orders o join public.guest_registrations g on g.id = o.guest_id
    where o.stripe_checkout_session_id = ${sessionId} and o.status = 'paid' and g.duplicate_for is null
  `;
  return row?.secret ?? null;
}

/**
 * "ticket": the account now has it. "has-ticket": it already had one, so this payment is to refund.
 * "saved": there was nothing to pay when they finished, but now there is, such as after a coupon's
 * last use went to someone else. Their answers are on the account, and they go back to Payment.
 */
export type Claim = "ticket" | "has-ticket" | "saved";

/**
 * Moves a finished registration to the account whose email was just verified, and gives it the
 * ticket. `here` is when it's the same browser: the name they typed then replaces the account's.
 */
export async function claimGuest(sql: Db, guestId: string, userId: string, { here }: { here: boolean }): Promise<Claim | null> {
  return sql.begin(async (tx) => {
    const db = tx as unknown as Db;
    const [guest] = await db<{ editionId: string }[]>`
      select edition_id as "editionId" from public.guest_registrations where id = ${guestId} and duplicate_for is null for update
    `;
    // Claimed already, by a second click on the link.
    if (!guest) return null;
    const editionId = Number(guest.editionId);
    const [order] = await db<{ id: string; status: string; tierId: string | null; cents: number; sessionId: string | null; code: string | null }[]>`
      select o.id, o.status, o.tier_id as "tierId", o.amount_cents as cents, o.stripe_checkout_session_id as "sessionId", d.code
      from public.orders o left join public.discount_codes d on d.id = o.discount_code_id
      where o.guest_id = ${guestId} and ${finishedOrder(db)} order by o.status limit 1 for update of o
    `;
    if (!order) return null;

    await copyAnswers(db, guestId, userId, here);
    const orderId = Number(order.id);
    let result: Claim = "saved";
    if (order.status === "paid" || (await stillFree(db, { editionId, guestId, tierId: order.tierId, code: order.code }))) {
      const given = await giveTicket(db, { orderId, buyerId: userId, editionId, tierId: order.tierId, amountCents: order.cents, sessionId: order.sessionId });
      if (!given && order.status === "paid") {
        // Kept with its order, for admins to refund.
        await db`update public.guest_registrations set duplicate_for = ${userId}, updated_at = now() where id = ${guestId}`;
        return "has-ticket" as const;
      }
      if (given) result = "ticket";
    }
    if (result === "saved") await db`delete from public.orders where id = ${orderId}`;
    // Any other checkout they left open would still give this account its ticket if it's paid.
    await db`update public.orders set buyer_id = ${userId}, guest_id = null where guest_id = ${guestId}`;
    await db`delete from public.guest_registrations where id = ${guestId}`;
    return result;
  }) as Promise<Claim | null>;
}

/** Copies a registration's name, answers and progress to an account. The name replaces the account's own only when `here`. */
async function copyAnswers(db: Db, guestId: string, userId: string, here: boolean) {
  await db`
    update public.profiles p set first_name = g.first_name, last_name = g.last_name, updated_at = now()
    from public.guest_registrations g
    where g.id = ${guestId} and p.id = ${userId} and (${here} or coalesce(trim(p.first_name), '') = '')
  `;
  await db`
    insert into public.registration_answers (profile_id, edition_id, question, answer, answered_at)
    select ${userId}, g.edition_id, a.key, a.value->>'answer', (a.value->>'at')::timestamptz
    from public.guest_registrations g, jsonb_each(g.answers) a where g.id = ${guestId}
    on conflict (profile_id, edition_id, question) do update set answer = excluded.answer, updated_at = now()
  `;
  await db`
    insert into public.registrations (profile_id, edition_id, tier_id, questions_saved_at)
    select ${userId}, edition_id, tier_id, questions_saved_at from public.guest_registrations where id = ${guestId}
    on conflict (profile_id, edition_id) do update
    set tier_id = excluded.tier_id, questions_saved_at = coalesce(registrations.questions_saved_at, excluded.questions_saved_at), updated_at = now()
  `;
}

/** Whether there's still nothing to pay for a ticket chosen earlier, with the coupon it was chosen with. */
async function stillFree(sql: Db, args: { editionId: number; guestId: string; tierId: string | null; code: string | null }): Promise<boolean> {
  if (!(await isRegistrationOpen(sql, args.editionId))) return false;
  const [tier] = await sql<{ priceCents: number }[]>`select price_cents as "priceCents" from public.ticket_tiers where id = ${args.tierId}`;
  if (!tier) return false;
  const coupon = args.code ? await findUsableCode(sql, { editionId: args.editionId, buyer: { guestId: args.guestId }, code: args.code }) : null;
  return typeof coupon !== "string" && discountedPrice(tier.priceCents, coupon) === 0;
}

/**
 * Connects the finished registrations that asked for the address an account has just signed in with,
 * or that went to Google from this browser. With nothing paid, only a recent one counts, so nobody
 * finds a stranger's answers on their account later. Null when there's nothing to connect.
 */
export async function claimOnSignIn(sql: Db, userId: string, secret: string | null): Promise<Claim | null> {
  const guests = await sql<{ id: string; here: boolean }[]>`
    select g.id, coalesce(g.secret = ${secret}, false) as here
    from public.guest_registrations g join auth.users u on u.id = ${userId}
    where g.duplicate_for is null
      and (lower(g.email) = lower(u.email) or (g.secret = ${secret} and g.google_at > now() - interval '30 minutes'))
      and exists (
        select 1 from public.orders o where o.guest_id = g.id and ${finishedOrder(sql)}
          and (o.status = 'paid' or g.updated_at > now() - interval '2 hours')
      )
    order by here desc, g.created_at
  `;
  let result: Claim | null = null;
  for (const guest of guests) {
    const claim = await claimGuest(sql, guest.id, userId, guest);
    // A second payment is worth saying even when the first gave the ticket.
    if (claim === "has-ticket" || !result) result = claim ?? result;
  }
  if (!result && secret) await adoptDraft(sql, userId, secret);
  return result;
}

/**
 * Someone who began registering, then signed in to the account they have: what they'd just typed
 * goes with them, unless the account has begun registering itself. A payment page they left open
 * still finds the registration it was opened for, so that stays.
 */
async function adoptDraft(sql: Db, userId: string, secret: string) {
  const [draft] = await sql<{ id: string }[]>`
    select g.id from public.guest_registrations g
    where g.secret = ${secret} and g.first_name <> '' and g.updated_at > now() - interval '2 hours'
      and not exists (select 1 from public.orders o where o.guest_id = g.id and o.status <> 'pending')
      and not exists (select 1 from public.registrations r where r.profile_id = ${userId} and r.edition_id = g.edition_id)
      and not exists (select 1 from public.tickets t where t.profile_id = ${userId} and t.edition_id = g.edition_id and t.status = 'paid')
  `;
  if (draft) await copyAnswers(sql, draft.id, userId, true);
}

/**
 * Erases the details of registrations left unpaid for 30 days. What's left says only that someone
 * started, and how far they got, for Insights (insight-funnels.server.ts).
 */
export async function purgeGuestRegistrations(sql: Db): Promise<void> {
  await sql`
    update public.guest_registrations g
    set first_name = '', last_name = '', answers = '{}', email = null, payer_email = null, google_at = null
    where g.updated_at < now() - make_interval(days => ${KEEP_DAYS}) and g.first_name <> ''
      and not exists (select 1 from public.orders o where o.guest_id = g.id and o.status = 'paid')
  `;
}
