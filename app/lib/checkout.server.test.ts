import { expect, test } from "vitest";

import { attachCheckoutSession, completeCheckout, startOrder } from "./checkout.server";
import type { Db } from "./db.server";
import type { CheckoutSession } from "./stripe.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function setup(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`buyer-${crypto.randomUUID().slice(0, 6)}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2093) returning id`;
  const editionId = Number(edition!.id);
  const tier = async (name: string, cents: number) => {
    const [row] = await tx<{ id: string }[]>`
      insert into public.ticket_tiers (edition_id, name, price_cents) values (${editionId}, ${name}, ${cents}) returning id
    `;
    return Number(row!.id);
  };
  return { userId: user!.id, editionId, standard: await tier("Standard", 5000), abundant: await tier("Abundant", 10000) };
}

const paid = (orderId: number, amount: number): CheckoutSession => ({
  id: `cs_test_${orderId}`,
  url: null,
  status: "complete",
  payment_status: "paid",
  amount_total: amount,
  client_reference_id: String(orderId),
  metadata: { order_id: String(orderId) },
});

test("a tier becomes one pending order at its price, and paying gives the ticket once", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId, standard, abundant } = await setup(tx);
    const first = await startOrder(tx, { editionId, buyer: { userId }, tierId: standard });
    expect(first).toMatchObject({ amountCents: 5000, tierName: "Standard" });
    await attachCheckoutSession(tx, first!.orderId, "cs_test_old");

    // Coming back and choosing another tier reuses the unfinished order.
    const again = await startOrder(tx, { editionId, buyer: { userId }, tierId: abundant });
    expect(again).toMatchObject({ orderId: first!.orderId, amountCents: 10000 });
    await attachCheckoutSession(tx, again!.orderId, paid(again!.orderId, 10000).id);
    expect(await tx`select count(*)::int as n from public.orders where buyer_id = ${userId}`).toEqual([{ n: 1 }]);

    expect(await completeCheckout(tx, { ...paid(again!.orderId, 10000), payment_status: "unpaid", status: "open" })).toBe("unpaid");
    expect(await completeCheckout(tx, paid(again!.orderId, 10000))).toBe("completed");
    expect(await completeCheckout(tx, paid(again!.orderId, 10000))).toBe("already");
    const tickets = await tx`select status, amount_paid_cents as cents from public.tickets where profile_id = ${userId}`;
    expect([...tickets]).toEqual([{ status: "paid", cents: 10000 }]);
    const [order] = await tx`select status, amount_cents as cents from public.orders where id = ${again!.orderId}`;
    expect(order).toEqual({ status: "paid", cents: 10000 });
  });
});

test("a payment for someone who already holds a ticket leaves the order pending for a refund", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId, standard } = await setup(tx);
    const order = await startOrder(tx, { editionId, buyer: { userId }, tierId: standard });
    await attachCheckoutSession(tx, order!.orderId, paid(order!.orderId, 5000).id);
    await tx`insert into public.tickets (profile_id, edition_id, status) values (${userId}, ${editionId}, 'comp')`;
    expect(await completeCheckout(tx, paid(order!.orderId, 5000))).toBe("has-ticket");
    expect(await tx`select status from public.orders where id = ${order!.orderId}`).toEqual([{ status: "pending" }]);
  });
});

test("a tier from another edition isn't sold", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, standard } = await setup(tx);
    const [other] = await tx<{ id: string }[]>`insert into public.editions (year) values (2092) returning id`;
    expect(await startOrder(tx, { editionId: Number(other!.id), buyer: { userId }, tierId: standard })).toBeNull();
  });
});
