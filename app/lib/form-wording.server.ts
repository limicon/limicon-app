/**
 * Reading and saving what admins changed on the members' forms: their wording
 * (app/lib/form-wording.ts) and additions (app/lib/form-builder.ts). Nothing here checks who is
 * saving: callers check the `settings` privilege first.
 */
import type { Db } from "~/lib/db.server";
import { countAdditions, readAdditions, type FormAdditions } from "~/lib/form-builder";
import { FORM_IDS, wordingFor, type FormId, type Wording } from "~/lib/form-wording";

export type MemberForm = { wording: Wording; additions: FormAdditions };

export type FormEdit = {
  id: FormId;
  /** How many built-in texts are reworded. */
  edited: number;
  added: number;
  sections: number;
  hidden: number;
  updatedAt: Date | null;
  updatedBy: string | null;
};

/** The form as members see it now. */
export async function getMemberForm(sql: Db, id: FormId): Promise<MemberForm> {
  const [row] = await sql<{ texts: Record<string, unknown>; additions: unknown }[]>`
    select texts, additions from public.member_forms where id = ${id}
  `;
  return { wording: wordingFor(id, row?.texts), additions: readAdditions(id, row?.additions) };
}

/** Each form, with how much admins changed, and who last saved it. */
export async function listFormEdits(sql: Db): Promise<FormEdit[]> {
  const rows = await sql<{ id: FormId; texts: Record<string, unknown>; additions: unknown; updatedAt: Date; updatedBy: string | null }[]>`
    select f.id, f.texts, f.additions, f.updated_at as "updatedAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "updatedBy"
    from public.member_forms f
    left join public.profiles p on p.id = f.updated_by
    left join auth.users u on u.id = p.id
  `;
  return FORM_IDS.map((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) return { id, edited: 0, added: 0, sections: 0, hidden: 0, updatedAt: null, updatedBy: null };
    // Counts only texts the form still has.
    const original = wordingFor(id, null);
    const now = wordingFor(id, row.texts);
    const edited = Object.keys(original).filter((key) => now[key] !== original[key]).length;
    return { id, edited, ...countAdditions(readAdditions(id, row.additions)), updatedAt: row.updatedAt, updatedBy: row.updatedBy };
  });
}

/**
 * Replaces the form's changes: `changed` holds only texts that differ from the original, and
 * `additions` what admins added and hid.
 */
export async function saveMemberForm(sql: Db, id: FormId, changed: Record<string, string>, additions: FormAdditions, by: string) {
  await sql`
    insert into public.member_forms (id, texts, additions, updated_by)
    values (${id}, ${sql.json(changed as never)}, ${sql.json(additions as never)}, ${by})
    on conflict (id) do update set
      texts = excluded.texts, additions = excluded.additions, updated_by = excluded.updated_by, updated_at = now()
  `;
}
