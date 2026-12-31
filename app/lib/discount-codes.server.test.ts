import { afterEach, describe, expect, test, vi } from "vitest";

import { attachCheckoutSession, closeEarlierCheckout, completeOrder, startOrder } from "./checkout.server";
import type { Db } from "./db.server";
import type { DiscountCodeValues } from "./discount-codes";
import {
  addDiscountCode,
  deleteDiscountCode,
  findUsableCode,
  HOLD_MINUTES,
  listDiscountCodes,
  setDiscountCodeActive,
  type UsableCode,
} from "./discount-codes.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function setup(tx: Db) {
  const person = async () => {
    const [user] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role)
      values (gen_random_uuid(), ${`coupon-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
      returning id
    `;
    return user!.id;
  };
  const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2089) returning id`;
  const editionId = Number(edition!.id);
  const [tier] = await tx<{ id: string }[]>`
    insert into public.ticket_tiers (edition_id, name, price_cents) values (${editionId}, 'Standard', 5000) returning id
  `;
  return { editionId, tierId: Number(tier!.id), ada: await person(), bo: await person() };
}

const half: DiscountCodeValues = { code: "HALF", kind: "percent", value: 50, maxUses: null };

/** Finds the code for a buyer, failing the test if they can't use it. */
async function usable(tx: Db, editionId: number, userId: string, code: string): Promise<UsableCode> {
  const found = await findUsableCode(tx, { editionId, buyer: { userId }, code });
  if (typeof found === "string") throw new Error(found);
  return found;
}

describe("coupon codes", () => {
  test("are added once per edition, turned off and on, and removed only while no order names them", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, tierId, ada } = await setup(tx);
      expect(await addDiscountCode(tx, editionId, half)).toBe("added");
      expect(await addDiscountCode(tx, editionId, { ...half, value: 10 })).toBe("duplicate");
      const [code] = await listDiscountCodes(tx, editionId);
      expect(code).toMatchObject({ ...half, active: true, uses: 0, inOrders: false });

      await setDiscountCodeActive(tx, editionId, code!.id, false);
      expect(await findUsableCode(tx, { editionId, buyer: { userId: ada }, code: "HALF" })).toBe("invalid");
      await setDiscountCodeActive(tx, editionId, code!.id, true);

      await startOrder(tx, { editionId, buyer: { userId: ada }, tierId, discount: await usable(tx, editionId, ada, "HALF") });
      expect(await deleteDiscountCode(tx, editionId, code!.id)).toBe(false);

      await addDiscountCode(tx, editionId, { ...half, code: "UNUSED" });
      const unused = (await listDiscountCodes(tx, editionId)).find((c) => c.code === "UNUSED")!;
      expect(await deleteDiscountCode(tx, editionId, unused.id)).toBe(true);
      const [logged] = await tx`
        select old_row ->> 'code' as code from public.change_log
        where table_name = 'discount_codes' and action = 'delete' and row_id = ${String(unused.id)}
      `;
      expect(logged).toEqual({ code: "UNUSED" });
    });
  });

  test("work only in their own edition", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, ada } = await setup(tx);
      const [other] = await tx<{ id: string }[]>`insert into public.editions (year) values (2088) returning id`;
      await addDiscountCode(tx, Number(other!.id), half);
      expect(await findUsableCode(tx, { editionId, buyer: { userId: ada }, code: "HALF" })).toBe("invalid");
    });
  });

  test("set the order's price, and starting again without one puts back the full price", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, tierId, ada } = await setup(tx);
      await addDiscountCode(tx, editionId, half);
      const discount = await usable(tx, editionId, ada, "HALF");
      const order = await startOrder(tx, { editionId, buyer: { userId: ada }, tierId, discount });
      expect(order!.amountCents).toBe(2500);
      const read = () => tx`
        select amount_cents as amount, discount_cents as off, discount_code_id::int as code from public.orders where id = ${order!.orderId}
      `;
      expect([...(await read())]).toEqual([{ amount: 2500, off: 2500, code: discount.id }]);

      expect((await startOrder(tx, { editionId, buyer: { userId: ada }, tierId }))!.amountCents).toBe(5000);
      expect([...(await read())]).toEqual([{ amount: 5000, off: 0, code: null }]);
    });
  });

  test("hold a limited use during checkout, count it once paid, and free it if unfinished or refunded", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, tierId, ada, bo } = await setup(tx);
      await addDiscountCode(tx, editionId, { ...half, code: "ONCE", value: 100, maxUses: 1 });
      const order = await startOrder(tx, { editionId, buyer: { userId: ada }, tierId, discount: await usable(tx, editionId, ada, "ONCE") });
      const forBo = () => findUsableCode(tx, { editionId, buyer: { userId: bo }, code: "ONCE" });

      // Ada's checkout holds the only use from Bo, but not from Ada trying again.
      expect(await forBo()).toBe("used-up");
      expect(await usable(tx, editionId, ada, "ONCE")).toMatchObject({ limited: true });

      await tx`update public.orders set created_at = now() - make_interval(mins => ${HOLD_MINUTES + 1}) where id = ${order!.orderId}`;
      expect(await forBo()).toMatchObject({ code: "ONCE" });

      expect(await completeOrder(asDb(tx), { orderId: order!.orderId, amountCents: 0, sessionId: null })).toBe("completed");
      expect(await forBo()).toBe("used-up");
      expect((await listDiscountCodes(tx, editionId))[0]).toMatchObject({ uses: 1, maxUses: 1 });

      await tx`update public.orders set status = 'refunded' where id = ${order!.orderId}`;
      expect(await forBo()).toMatchObject({ code: "ONCE" });
    });
  });
});

/** The test's transaction with the `begin` that the app's form posts have: a savepoint. */
function asDb(tx: Db): Db {
  const savepoint = (tx as unknown as { savepoint: (...args: unknown[]) => unknown }).savepoint;
  return new Proxy(tx, { get: (target, key) => (key === "begin" ? savepoint : Reflect.get(target, key)) });
}

describe("closeEarlierCheckout", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function withOpenCheckout(tx: Db) {
    const { editionId, tierId, ada } = await setup(tx);
    const order = await startOrder(tx, { editionId, buyer: { userId: ada }, tierId });
    await attachCheckoutSession(tx, order!.orderId, "cs_test_1");
    return { orderId: order!.orderId, close: () => closeEarlierCheckout(asDb(tx), "sk_test_x", { editionId, buyer: { userId: ada } }) };
  }

  /** Stands in for Stripe, answering each request in turn, and records what was asked. */
  function stripe(...answers: [status: number, body: object][]) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      asked.push(`${init.method} ${url.replace("https://api.stripe.com/v1", "")}`);
      const [status, body] = answers.shift()!;
      return new Response(JSON.stringify(body), { status });
    });
    return asked;
  }

  test("closes an open page, so its old price can't be paid", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { close } = await withOpenCheckout(tx);
      const asked = stripe([200, { id: "cs_test_1", status: "open" }], [200, { id: "cs_test_1", status: "expired" }]);
      expect(await close()).toBe("closed");
      expect(asked).toEqual(["GET /checkout/sessions/cs_test_1", "POST /checkout/sessions/cs_test_1/expire"]);
    });
  });

  test("completes the order instead when its page was already paid", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { orderId, close } = await withOpenCheckout(tx);
      stripe([200, { id: "cs_test_1", status: "complete", payment_status: "paid", amount_total: 5000, client_reference_id: String(orderId) }]);
      expect(await close()).toBe("paid");
      expect([...(await tx`select status from public.orders where id = ${orderId}`)]).toEqual([{ status: "paid" }]);
    });
  });

  test("says when a payment is processing, or a page might still be open", async () => {
    await inRolledBackTransaction(async (tx) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { orderId, close } = await withOpenCheckout(tx);
      stripe([200, { id: "cs_test_1", status: "complete", payment_status: "unpaid", client_reference_id: String(orderId) }]);
      expect(await close()).toBe("processing");
      // Paid between the two calls, so Stripe refuses to close it.
      stripe([200, { id: "cs_test_1", status: "open" }], [400, { error: { message: "Not open" } }]);
      expect(await close()).toBe("unavailable");
    });
  });

  test("goes on when Stripe doesn't have the page, as after switching keys", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { close } = await withOpenCheckout(tx);
      stripe([404, { error: { message: "No such checkout.session" } }]);
      expect(await close()).toBe("closed");
    });
  });
});
