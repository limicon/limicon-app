/**
 * The Users page's headline numbers about orders and ticket holders. Routes under /admin pass
 * `requireAdmin` first.
 */
import type { Db } from "~/lib/db.server";

export type OrderSummary = { orders: number; ticketsPurchased: number; revenueCents: number; incomplete: number };

/**
 * Completed orders, tickets bought, revenue and unfinished checkouts. Each order is one ticket,
 * so tickets bought are the paid orders. Checkouts left by people without an account aren't counted:
 * the Users page can't list them.
 */
export async function getOrderSummary(sql: Db, editionId: number): Promise<OrderSummary> {
  const [row] = await sql<OrderSummary[]>`
    select
      count(*) filter (where status in ('paid', 'comp'))::int as orders,
      count(*) filter (where status = 'paid')::int as "ticketsPurchased",
      coalesce(sum(amount_cents) filter (where status = 'paid'), 0)::int as "revenueCents",
      count(*) filter (where status = 'pending' and buyer_id is not null)::int as incomplete
    from public.orders where edition_id = ${editionId}
  `;
  return row!;
}

/** How many people hold a paid or comp ticket for the edition. */
export async function countGuests(sql: Db, editionId: number): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(distinct profile_id)::int as count from public.tickets
    where edition_id = ${editionId} and status in ('paid', 'comp')
  `;
  return row!.count;
}
