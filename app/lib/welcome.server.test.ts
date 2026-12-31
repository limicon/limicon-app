import { expect, test } from "vitest";

import { completeOrder, startOrder } from "./checkout.server";
import type { Db } from "./db.server";
import { connectTestDb } from "./test-db";
import { finishCompQuestions, finishTour, getWelcome, saveTourStop } from "./welcome.server";

// Runs against the local Supabase database, with the app's own connection options. Its edition
// years are used by no other test file, since files run at once and an edition's year is unique.
const { inRolledBackTransaction } = connectTestDb();

async function setUp(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`welcome-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2087) returning id`;
  const editionId = Number(edition!.id);
  const [tier] = await tx<{ id: string }[]>`
    insert into public.ticket_tiers (edition_id, name, price_cents) values (${editionId}, 'Standard', 5000) returning id
  `;
  return { userId: user!.id, editionId, tierId: Number(tier!.id) };
}

async function buy(tx: Db, args: { userId: string; editionId: number; tierId: number }) {
  const order = await startOrder(tx, { ...args, buyer: { userId: args.userId } });
  return completeOrder(tx, { orderId: order!.orderId, amountCents: 5000, sessionId: null });
}

test("paying leads to the tour, which remembers its stop and ends once", async () => {
  await inRolledBackTransaction(async (tx) => {
    const buyer = await setUp(tx);
    const { userId, editionId } = buyer;
    expect(await getWelcome(tx, userId, editionId)).toBeNull();
    expect(await buy(tx, buyer)).toBe("completed");
    expect(await getWelcome(tx, userId, editionId)).toEqual({ step: "tour", tourStop: 0 });

    await saveTourStop(tx, userId, editionId, 4);
    expect(await getWelcome(tx, userId, editionId)).toEqual({ step: "tour", tourStop: 4 });
    await finishTour(tx, userId, editionId);

    // Buying again after a refund doesn't repeat it.
    await tx`update public.tickets set status = 'refunded' where profile_id = ${userId}`;
    await tx`update public.orders set status = 'refunded' where buyer_id = ${userId}`;
    expect(await buy(tx, buyer)).toBe("completed");
    expect((await getWelcome(tx, userId, editionId))?.step).toBe("done");
  });
});

test("a comp ticket's holder starts the tour after the questions, and nobody else can that way", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    await tx`insert into public.tickets (profile_id, edition_id, status) values (${userId}, ${editionId}, 'comp')`;
    expect(await getWelcome(tx, userId, editionId)).toBeNull();
    await tx`insert into public.registrations (profile_id, edition_id, questions_saved_at) values (${userId}, ${editionId}, now())`;
    await finishCompQuestions(tx, userId, editionId);
    expect((await getWelcome(tx, userId, editionId))?.step).toBe("tour");

    // Finishing again doesn't restart it.
    await finishTour(tx, userId, editionId);
    await finishCompQuestions(tx, userId, editionId);
    expect((await getWelcome(tx, userId, editionId))?.step).toBe("done");

    // Without a comp ticket, the questions lead to payment.
    const [other] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role)
      values (gen_random_uuid(), ${`welcome-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated') returning id
    `;
    await tx`insert into public.registrations (profile_id, edition_id, questions_saved_at) values (${other!.id}, ${editionId}, now())`;
    await finishCompQuestions(tx, other!.id, editionId);
    expect(await getWelcome(tx, other!.id, editionId)).toBeNull();
  });
});
