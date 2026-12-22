/**
 * The FAQ (PUB-1): published entries for the public page, and the console's editing. Callers of
 * the editing functions are behind `requireAdmin`.
 */
import type { Db } from "~/lib/db.server";
import type { FaqCategory, FaqPlacement } from "~/lib/faq";

export type FaqEntry = { id: number; question: string; answer: string; category: FaqCategory };
export type AdminFaqEntry = FaqEntry & { published: boolean; updatedAt: Date; updatedBy: string | null };
export type FaqValues = { question: string; answer: string; category: FaqCategory; published: boolean };

/** Published entries, in the order admins set. */
export async function listPublishedFaq(sql: Db): Promise<FaqEntry[]> {
  const rows = await sql<(Omit<FaqEntry, "id"> & { id: string })[]>`
    select id, question, answer, coalesce(category, 'about') as category from public.faq_entries where published order by sort_order, id
  `;
  return rows.map((row) => ({ ...row, id: Number(row.id) }));
}

/** Every entry, drafts included, for the console. */
export async function listAllFaq(sql: Db): Promise<AdminFaqEntry[]> {
  const rows = await sql<(Omit<AdminFaqEntry, "id"> & { id: string })[]>`
    select f.id, f.question, f.answer, coalesce(f.category, 'about') as category, f.published, f.updated_at as "updatedAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "updatedBy"
    from public.faq_entries f
    left join public.profiles p on p.id = f.updated_by
    left join auth.users u on u.id = p.id
    order by f.sort_order, f.id
  `;
  return rows.map((row) => ({ ...row, id: Number(row.id) }));
}

/** Adds a question at the end of its headline's, and returns its id. */
export async function addFaq(sql: Db, v: FaqValues, by: string): Promise<number> {
  const [row] = await sql<{ id: number }[]>`
    insert into public.faq_entries (question, answer, category, published, sort_order, updated_by)
    values (${v.question}, ${v.answer}, ${v.category}, ${v.published},
            (select coalesce(max(sort_order), -1) + 1 from public.faq_entries), ${by})
    returning id
  `;
  return row!.id;
}

export async function updateFaq(sql: Db, id: number, v: FaqValues, by: string) {
  await sql`
    update public.faq_entries set question = ${v.question}, answer = ${v.answer}, category = ${v.category}, published = ${v.published},
      updated_by = ${by}, updated_at = now()
    where id = ${id}
  `;
}

export async function deleteFaq(sql: Db, id: number) {
  await sql`delete from public.faq_entries where id = ${id}`;
}

/**
 * Puts the questions in this order, each under its headline. One added by someone else meanwhile
 * keeps its headline and goes after these, and one deleted meanwhile stays deleted.
 */
export async function arrangeFaq(sql: Db, order: FaqPlacement[]) {
  await sql`
    update public.faq_entries f set category = v.category, sort_order = v.place
    from unnest(${order.map((p) => p.id)}::bigint[], ${order.map((p) => p.category)}::text[]) with ordinality as v (id, category, place)
    where f.id = v.id and (f.category is distinct from v.category or f.sort_order <> v.place)
  `;
}
