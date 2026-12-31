/**
 * Buying a ticket (REG-6): the member picks a tier on the tickets page, the app records a pending
 * order at that tier's price, less any coupon, and Stripe Checkout takes the payment. A paid Checkout Session,
 * whether its webhook or the member's return to the site arrives first, turns the order paid and
 * gives the ticket, once.
 */
import type { Db } from "~/lib/db.server";
import { discountedPrice } from "~/lib/discount-codes";
import type { UsableCode } from "~/lib/discount-codes.server";
import { describeError } from "~/lib/log-error";
import { expireCheckoutSession, retrieveCheckoutSession, StripeError, type CheckoutSession } from "~/lib/stripe.server";

/** Whose order it is: an account's, or that of someone registering who hasn't verified an email yet. */
export type Buyer = { userId: string } | { guestId: string };
const isBuyer = (sql: Db, buyer: Buyer) => ("userId" in buyer ? sql`buyer_id = ${buyer.userId}` : sql`guest_id = ${buyer.guestId}`);

export type PendingOrder = { orderId: number; amountCents: number; tierName: string };

/**
 * Closes the Stripe page from the member's earlier checkout, so it can't be paid at an old price
 * or with a coupon since dropped. "paid" means it had been paid, and its order is now complete.
 * "processing" means Stripe is still collecting the payment. "unavailable" means the page might
 * still be open, so no new one may start. Call it inside the form post's transaction: its lock
 * makes a double click wait for the first post's page.
 */
export async function closeEarlierCheckout(
  sql: Db,
  secretKey: string,
  args: { editionId: number; buyer: Buyer },
): Promise<"closed" | "paid" | "processing" | "unavailable"> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`checkout:${args.editionId}:${Object.values(args.buyer)[0]}`}, 0))`;
  const orders = await sql<{ sessionId: string }[]>`
    select stripe_checkout_session_id as "sessionId" from public.orders
    where ${isBuyer(sql, args.buyer)} and edition_id = ${args.editionId} and status = 'pending'
      and stripe_checkout_session_id is not null
  `;
  for (const { sessionId } of orders) {
    try {
      const session = await retrieveCheckoutSession(secretKey, sessionId);
      if (session.status === "complete") {
        const result = await completeCheckout(sql, session);
        return result === "completed" || result === "already" ? "paid" : result === "unpaid" ? "processing" : "unavailable";
      }
      if (session.status === "open") await expireCheckoutSession(secretKey, sessionId);
    } catch (error) {
      // Stripe has no such page under this key, as after moving from test keys to live ones.
      if (error instanceof StripeError && error.status === 404) continue;
      console.error({ message: "Couldn't close an earlier checkout", error: describeError(error) });
      return "unavailable";
    }
  }
  return "closed";
}

/**
 * The member's order for a tier of the edition, at its price less `discount`, pending until paid.
 * The caller has checked the discount with `findUsableCode` and closed any earlier checkout, both
 * in this transaction. A member who comes back
 * after leaving checkout reuses their latest unfinished order, so the console lists one
 * incomplete checkout per person. Null when the tier isn't this edition's.
 */
export async function startOrder(sql: Db, args: { editionId: number; buyer: Buyer; tierId: number; discount?: UsableCode | null }): Promise<PendingOrder | null> {
  const [tier] = await sql<{ name: string; priceCents: number }[]>`
    select name, price_cents as "priceCents" from public.ticket_tiers where id = ${args.tierId} and edition_id = ${args.editionId}
  `;
  if (!tier) return null;
  const amountCents = discountedPrice(tier.priceCents, args.discount ?? null);
  const codeId = args.discount?.id ?? null;
  const discountCents = tier.priceCents - amountCents;
  const [reused] = await sql<{ id: string }[]>`
    update public.orders set tier_id = ${args.tierId}, amount_cents = ${amountCents}, discount_code_id = ${codeId},
      discount_cents = ${discountCents}, created_at = now(), stripe_checkout_session_id = null
    where id = (
      select id from public.orders
      where ${isBuyer(sql, args.buyer)} and edition_id = ${args.editionId} and status = 'pending'
      order by created_at desc limit 1
    )
    returning id
  `;
  const [order] = reused
    ? [reused]
    : await sql<{ id: string }[]>`
        insert into public.orders (edition_id, buyer_id, guest_id, tier_id, status, amount_cents, discount_code_id, discount_cents)
        values (${args.editionId}, ${"userId" in args.buyer ? args.buyer.userId : null}, ${"guestId" in args.buyer ? args.buyer.guestId : null}, ${args.tierId}, 'pending', ${amountCents}, ${codeId}, ${discountCents})
        returning id
      `;
  return { orderId: Number(order!.id), amountCents, tierName: tier.name };
}

export async function attachCheckoutSession(sql: Db, orderId: number, sessionId: string) {
  await sql`update public.orders set stripe_checkout_session_id = ${sessionId} where id = ${orderId} and status = 'pending'`;
}

export type CompleteResult = "completed" | "already" | "has-ticket" | "unpaid" | "unknown-order" | "other-session";

/**
 * Marks an order paid and gives its buyer the ticket. `amountCents` is what was actually paid.
 * Running it again for the same order changes nothing, so the webhook and the return page can
 * both call it. A buyer who meanwhile got a ticket another way keeps that one, and this order
 * stays pending for admins to refund. Someone who hasn't verified an email gets the ticket when
 * they do (guest-registration.server.ts); until then `payerEmail` is where we can reach them.
 */
export async function completeOrder(
  sql: Db,
  args: { orderId: number; amountCents: number; sessionId: string | null; payerEmail?: string | null },
): Promise<CompleteResult> {
  return sql.begin(async (tx) => {
    const db = tx as unknown as Db;
    const [order] = await db<{ status: string; buyerId: string | null; guestId: string | null; editionId: string; tierId: string | null }[]>`
      select status, buyer_id as "buyerId", guest_id as "guestId", edition_id as "editionId", tier_id as "tierId"
      from public.orders where id = ${args.orderId} for update
    `;
    if (!order) return "unknown-order" as const;
    if (order.status === "paid") return "already" as const;
    if (order.status !== "pending") return "unknown-order" as const;
    if (order.buyerId === null) {
      await db`
        update public.orders
        set status = 'paid', amount_cents = ${args.amountCents}, completed_at = now(), stripe_checkout_session_id = ${args.sessionId}
        where id = ${args.orderId}
      `;
      await db`update public.guest_registrations set payer_email = ${args.payerEmail ?? null}, updated_at = now() where id = ${order.guestId}`;
      // For someone who pays and leaves. Verifying an email deletes these with the registration.
      await db`
        insert into public.email_outbox (automation, guest_id, dedupe, send_after)
        select 'ticket_unconnected', ${order.guestId}, 'ticket_unconnected:' || t.wait || ':' || ${order.guestId}::text, now() + t.wait::interval
        from unnest(array['15 minutes', '24 hours']) as t (wait)
        on conflict (dedupe) do nothing
      `;
      return "completed" as const;
    }
    const given = await giveTicket(db, {
      orderId: args.orderId, buyerId: order.buyerId, editionId: Number(order.editionId), tierId: order.tierId, amountCents: args.amountCents, sessionId: args.sessionId,
    });
    return given ? ("completed" as const) : ("has-ticket" as const);
  }) as Promise<CompleteResult>;
}

/**
 * Gives an account the ticket its order paid for, and starts the welcome tour, once per edition.
 * False, changing nothing, when it already holds one. Call it inside a transaction.
 */
export async function giveTicket(
  db: Db,
  args: { orderId: number; buyerId: string; editionId: number; tierId: string | null; amountCents: number; sessionId: string | null },
): Promise<boolean> {
  const held = await db`
    select 1 from public.tickets
    where profile_id = ${args.buyerId} and edition_id = ${args.editionId} and status in ('paid', 'comp')
  `;
  if (held.length) return false;
  await db`
    update public.orders
    set status = 'paid', buyer_id = ${args.buyerId}, guest_id = null, amount_cents = ${args.amountCents},
        completed_at = coalesce(completed_at, now()), stripe_checkout_session_id = ${args.sessionId}
    where id = ${args.orderId}
  `;
  await db`
    insert into public.tickets (profile_id, edition_id, tier_id, status, amount_paid_cents, order_id, stripe_checkout_session_id)
    values (${args.buyerId}, ${args.editionId}, ${args.tierId}, 'paid', ${args.amountCents}, ${args.orderId}, ${args.sessionId})
  `;
  await db`
    insert into public.registrations (profile_id, edition_id, tier_id, welcome_step)
    values (${args.buyerId}, ${args.editionId}, ${args.tierId}, 'tour')
    on conflict (profile_id, edition_id) do update
    set welcome_step = coalesce(registrations.welcome_step, 'tour'), updated_at = now()
  `;
  return true;
}

/**
 * Completes the order a Checkout Session paid for. Sessions come only from Stripe's API or a signed
 * webhook, but the Stripe account takes another business's payments too, and a payment link lets the
 * payer set its reference. So the session must be the one this app opened for the order; any other is "other-session".
 */
export async function completeCheckout(sql: Db, session: CheckoutSession): Promise<CompleteResult> {
  if (session.status !== "complete" || session.payment_status === "unpaid") return "unpaid";
  const orderId = Number(session.client_reference_id ?? session.metadata?.order_id);
  if (!Number.isInteger(orderId) || orderId <= 0) return "unknown-order";
  const [opened] = await sql`select 1 from public.orders where id = ${orderId} and stripe_checkout_session_id = ${session.id}`;
  if (!opened) return "other-session";
  return completeOrder(sql, { orderId, amountCents: session.amount_total ?? 0, sessionId: session.id, payerEmail: session.customer_details?.email });
}
