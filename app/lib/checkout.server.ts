/**
 * Buying a ticket (REG-6): the member picks a tier on the tickets page, the app records a pending
 * order at that tier's price, and Stripe Checkout takes the payment. A paid Checkout Session,
 * whether its webhook or the member's return to the site arrives first, turns the order paid and
 * gives the ticket, once.
 */
import type { Db } from "~/lib/db.server";
import type { CheckoutSession } from "~/lib/stripe.server";

export type PendingOrder = { orderId: number; amountCents: number; tierName: string };

/**
 * The member's order for a tier of the edition, pending until paid. A member who comes back
 * after leaving checkout reuses their latest unfinished order, so the console lists one
 * incomplete checkout per person. Null when the tier isn't this edition's.
 */
export async function startOrder(sql: Db, args: { editionId: number; userId: string; tierId: number }): Promise<PendingOrder | null> {
  const [tier] = await sql<{ name: string; priceCents: number }[]>`
    select name, price_cents as "priceCents" from public.ticket_tiers where id = ${args.tierId} and edition_id = ${args.editionId}
  `;
  if (!tier) return null;
  const [reused] = await sql<{ id: string }[]>`
    update public.orders set tier_id = ${args.tierId}, amount_cents = ${tier.priceCents}, created_at = now(), stripe_checkout_session_id = null
    where id = (
      select id from public.orders
      where buyer_id = ${args.userId} and edition_id = ${args.editionId} and status = 'pending'
      order by created_at desc limit 1
    )
    returning id
  `;
  const [order] = reused
    ? [reused]
    : await sql<{ id: string }[]>`
        insert into public.orders (edition_id, buyer_id, tier_id, status, amount_cents)
        values (${args.editionId}, ${args.userId}, ${args.tierId}, 'pending', ${tier.priceCents})
        returning id
      `;
  return { orderId: Number(order!.id), amountCents: tier.priceCents, tierName: tier.name };
}

export async function attachCheckoutSession(sql: Db, orderId: number, sessionId: string) {
  await sql`update public.orders set stripe_checkout_session_id = ${sessionId} where id = ${orderId} and status = 'pending'`;
}

export type CompleteResult = "completed" | "already" | "has-ticket" | "unpaid" | "unknown-order";

/**
 * Marks an order paid and gives its buyer the ticket. `amountCents` is what was actually paid.
 * Running it again for the same order changes nothing, so the webhook and the return page can
 * both call it. A buyer who meanwhile got a ticket another way keeps that one, and this order
 * stays pending for admins to refund.
 */
export async function completeOrder(sql: Db, args: { orderId: number; amountCents: number; sessionId: string | null }): Promise<CompleteResult> {
  return sql.begin(async (tx) => {
    const db = tx as unknown as Db;
    const [order] = await db<{ status: string; buyerId: string; editionId: string; tierId: string | null }[]>`
      select status, buyer_id as "buyerId", edition_id as "editionId", tier_id as "tierId"
      from public.orders where id = ${args.orderId} for update
    `;
    if (!order) return "unknown-order" as const;
    if (order.status === "paid") return "already" as const;
    if (order.status !== "pending") return "unknown-order" as const;
    const held = await db`
      select 1 from public.tickets
      where profile_id = ${order.buyerId} and edition_id = ${order.editionId} and status in ('paid', 'comp')
    `;
    if (held.length) return "has-ticket" as const;
    await db`
      update public.orders
      set status = 'paid', amount_cents = ${args.amountCents}, completed_at = now(), stripe_checkout_session_id = ${args.sessionId}
      where id = ${args.orderId}
    `;
    await db`
      insert into public.tickets (profile_id, edition_id, tier_id, status, amount_paid_cents, order_id, stripe_checkout_session_id)
      values (${order.buyerId}, ${order.editionId}, ${order.tierId}, 'paid', ${args.amountCents}, ${args.orderId}, ${args.sessionId})
    `;
    return "completed" as const;
  }) as Promise<CompleteResult>;
}

/** Completes the order a Checkout Session paid for. Sessions come only from Stripe's API or a signed webhook. */
export async function completeCheckout(sql: Db, session: CheckoutSession): Promise<CompleteResult> {
  if (session.status !== "complete" || session.payment_status === "unpaid") return "unpaid";
  const orderId = Number(session.client_reference_id ?? session.metadata?.order_id);
  if (!Number.isInteger(orderId) || orderId <= 0) return "unknown-order";
  return completeOrder(sql, { orderId, amountCents: session.amount_total ?? 0, sessionId: session.id });
}
