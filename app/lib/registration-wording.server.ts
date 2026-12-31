/**
 * Reading and saving the registration steps' wording (app/lib/registration-wording.ts), kept in
 * `member_forms` beside the members' forms' wording. Nothing here checks who is saving: callers
 * check `mayEditRegistration` first.
 */
import type { Db } from "~/lib/db.server";
import { registrationWording, type RegistrationWording } from "~/lib/registration-wording";

export async function getRegistrationWording(sql: Db): Promise<RegistrationWording> {
  const [row] = await sql<{ texts: Record<string, unknown> }[]>`select texts from public.member_forms where id = 'registration'`;
  return registrationWording(row?.texts);
}

/** Saves what changed and leaves the rest, so two admins editing different things both keep theirs. */
export async function saveRegistrationWording(sql: Db, { texts, originals }: { texts: Record<string, string>; originals: string[] }, by: string) {
  await sql`
    insert into public.member_forms as f (id, texts, updated_by)
    values ('registration', ${sql.json(texts)}, ${by})
    on conflict (id) do update set
      texts = (f.texts - ${originals}::text[]) || excluded.texts,
      updated_by = excluded.updated_by, updated_at = now()
  `;
}
