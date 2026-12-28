/**
 * Reading and saving the registration steps' wording and the profile questions they require
 * (app/lib/registration-wording.ts), kept in `member_forms` beside the members' forms' wording:
 * `texts` holds the wording, and `additions` {"required": {"bio": true}}. Nothing here checks who is
 * saving: callers check `mayEditRegistration` first.
 */
import type { Db } from "~/lib/db.server";
import type { ProfileQuestion } from "~/lib/profile-form";
import { registrationWording, requiredQuestions, type RegistrationWording } from "~/lib/registration-wording";

export async function getRegistrationWording(sql: Db): Promise<RegistrationWording> {
  return (await getRegistrationSetup(sql)).wording;
}

/** The wording, with the profile questions people must answer to finish registering. */
export async function getRegistrationSetup(sql: Db): Promise<{ wording: RegistrationWording; required: ProfileQuestion[] }> {
  const [row] = await sql<{ texts: Record<string, unknown>; required: unknown }[]>`
    select texts, additions->'required' as required from public.member_forms where id = 'registration'
  `;
  return { wording: registrationWording(row?.texts), required: requiredQuestions(row?.required) };
}

/** Saves what changed and leaves the rest, so two admins editing different things both keep theirs. */
export async function saveRegistrationSetup(
  sql: Db,
  { texts, originals, required }: { texts: Record<string, string>; originals: string[]; required: Partial<Record<ProfileQuestion, boolean>> },
  by: string,
) {
  await sql`
    insert into public.member_forms as f (id, texts, additions, updated_by)
    values ('registration', ${sql.json(texts)}, ${sql.json({ required })}, ${by})
    on conflict (id) do update set
      texts = (f.texts - ${originals}::text[]) || excluded.texts,
      additions = jsonb_build_object('required', coalesce(f.additions->'required', '{}') || (excluded.additions->'required')),
      updated_by = excluded.updated_by, updated_at = now()
  `;
}
