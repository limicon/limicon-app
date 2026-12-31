import type { Buyer } from "~/lib/checkout.server";
import type { Db } from "~/lib/db.server";
import type { Discount, DiscountCodeValues } from "~/lib/discount-codes";

/**
 * How long an unfinished checkout holds its use of a limited code. Its Stripe page closes first,
 * after `LIMITED_CHECKOUT_MINUTES`, so nobody can pay once their use may have gone to someone
 * else. Stripe pages stay open at least 30 minutes.
 */
export const HOLD_MINUTES = 35;
export const LIMITED_CHECKOUT_MINUTES = 31;

export type DiscountCode = DiscountCodeValues & {
  id: number;
  active: boolean;
  /** Tickets bought with it, not counting refunds. */
  uses: number;
  /** Whether any order names it, even an unfinished or refunded one. */
  inOrders: boolean;
};

export async function listDiscountCodes(sql: Db, editionId: number): Promise<DiscountCode[]> {
  const rows = await sql<(Omit<DiscountCode, "id"> & { id: string })[]>`
    select d.id, d.code, d.kind, d.value, d.max_uses as "maxUses", d.active,
           (select count(*) from public.orders o where o.discount_code_id = d.id and o.status = 'paid')::int as uses,
           exists (select 1 from public.orders o where o.discount_code_id = d.id) as "inOrders"
    from public.discount_codes d
    where d.edition_id = ${editionId}
    order by d.active desc, d.code
  `;
  return rows.map((row) => ({ ...row, id: Number(row.id) }));
}

/** Adds a code, or returns "duplicate" when the edition already has it, on or off. */
export async function addDiscountCode(sql: Db, editionId: number, v: DiscountCodeValues): Promise<"added" | "duplicate"> {
  const rows = await sql`
    insert into public.discount_codes (edition_id, code, kind, value, max_uses)
    values (${editionId}, ${v.code}, ${v.kind}, ${v.value}, ${v.maxUses})
    on conflict (edition_id, code) do nothing
    returning id
  `;
  return rows.length ? "added" : "duplicate";
}

export async function setDiscountCodeActive(sql: Db, editionId: number, id: number, active: boolean) {
  await sql`update public.discount_codes set active = ${active} where id = ${id} and edition_id = ${editionId}`;
}

/** Removes a code no order names. Returns false when one does. */
export async function deleteDiscountCode(sql: Db, editionId: number, id: number): Promise<boolean> {
  const rows = await sql`
    delete from public.discount_codes d
    where d.id = ${id} and d.edition_id = ${editionId}
      and not exists (select 1 from public.orders o where o.discount_code_id = d.id)
    returning id
  `;
  return rows.length > 0;
}

export type UsableCode = Discount & { id: number; code: string; limited: boolean };

/**
 * The code a buyer entered, already in capitals, if they can use it now. A limited code's uses are
 * its paid orders plus other buyers' checkouts from the last `HOLD_MINUTES`. Its row stays locked
 * until the form post's transaction ends, so two buyers can't both take the last use.
 */
export async function findUsableCode(
  sql: Db,
  args: { editionId: number; buyer: Buyer; code: string },
): Promise<UsableCode | "invalid" | "used-up"> {
  const [row] = await sql<{ id: string; code: string; kind: Discount["kind"]; value: number; maxUses: number | null }[]>`
    select id, code, kind, value, max_uses as "maxUses" from public.discount_codes
    where edition_id = ${args.editionId} and code = ${args.code} and active
  `;
  if (!row) return "invalid";
  if (row.maxUses !== null) {
    await sql`select 1 from public.discount_codes where id = ${row.id} for no key update`;
    const [used] = await sql<{ count: number }[]>`
      select count(*)::int as count from public.orders
      where discount_code_id = ${row.id}
        and (status = 'paid' or (
          status = 'pending'
          and ${"userId" in args.buyer ? sql`buyer_id is distinct from ${args.buyer.userId}` : sql`guest_id is distinct from ${args.buyer.guestId}`}
          and created_at > now() - make_interval(mins => ${HOLD_MINUTES})
        ))
    `;
    if (used!.count >= row.maxUses) return "used-up";
  }
  return { id: Number(row.id), code: row.code, kind: row.kind, value: row.value, limited: row.maxUses !== null };
}
