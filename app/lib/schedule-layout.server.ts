import type { ScheduleLayout } from "~/lib/calendar";
import type { Db } from "~/lib/db.server";

/** The schedule layout a member last picked (CAL-1), or null before they've picked one. */
export async function getScheduleLayout(sql: Db, userId: string): Promise<ScheduleLayout | null> {
  const [row] = await sql<{ layout: ScheduleLayout | null }[]>`
    select schedule_layout as layout from public.profiles where id = ${userId}
  `;
  return row?.layout ?? null;
}

/** Saves the layout a member picked, so the schedule opens on it on every visit and device. */
export async function saveScheduleLayout(sql: Db, userId: string, layout: ScheduleLayout) {
  await sql`
    update public.profiles set schedule_layout = ${layout}, updated_at = now()
    where id = ${userId} and schedule_layout is distinct from ${layout}
  `;
}

export type LayoutCounts = Record<ScheduleLayout, number> & { unpicked: number };

/** How many members have each layout as their default, for the admin Overview. */
export async function scheduleLayoutCounts(sql: Db): Promise<LayoutCounts> {
  const rows = await sql<{ layout: ScheduleLayout | null; count: number }[]>`
    select schedule_layout as layout, count(*)::int as count from public.profiles group by schedule_layout
  `;
  const counts: LayoutCounts = { list: 0, "3day": 0, month: 0, unpicked: 0 };
  for (const { layout, count } of rows) counts[layout ?? "unpicked"] = count;
  return counts;
}
