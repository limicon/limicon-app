import type { Db } from "~/lib/db.server";
import {
  blankRegistration,
  DEFAULT_FIELDS,
  isAnswered,
  type RegistrationField,
  splitFields,
  type RegistrationInput,
  type RegistrationProgress,
  type RegistrationValues,
} from "~/lib/registration-form";

/** Whether admins have opened registration for an edition (REG-10). */
export async function isRegistrationOpen(sql: Db, editionId: number): Promise<boolean> {
  const [row] = await sql<{ open: boolean }[]>`
    select registration_open as open from public.editions where id = ${editionId}
  `;
  return row?.open ?? false;
}

/**
 * Whether anyone registered here for an earlier Limicon, so there may be details to fill in: only
 * then does registration ask people whether they're new.
 */
export async function hasReturningMembers(sql: Db, editionId: number): Promise<boolean> {
  const [row] = await sql<{ found: boolean }[]>`
    select exists (
      select 1 from public.registration_answers a join public.editions e on e.id = a.edition_id
      where e.year < (select year from public.editions where id = ${editionId})
    ) as found
  `;
  return row?.found ?? false;
}

/** Whether the signed-in member already holds a ticket for an edition. */
export async function hasTicket(sql: Db, userId: string, editionId: number): Promise<boolean> {
  const [row] = await sql<{ found: boolean }[]>`
    select exists (
      select 1 from public.tickets
      where profile_id = ${userId} and edition_id = ${editionId} and status in ('paid', 'comp')
    ) as found
  `;
  return row?.found ?? false;
}

/** The registration form's fields for an edition, in order; the default form if it has none yet. */
export async function getRegistrationFields(sql: Db, editionId: number): Promise<RegistrationField[]> {
  const rows = await sql<RegistrationField[]>`
    select key, kind, label, help, required, link_url as "linkUrl", link_text as "linkText"
    from public.registration_fields where edition_id = ${editionId}
    order by sort_order, id
  `;
  return rows.length ? [...rows] : DEFAULT_FIELDS;
}

/**
 * Replaces an edition's fields with `fields`, in order. A field keeps its key, so answers already
 * given to it stay with it; answers to a removed field stay stored but no longer show.
 */
export async function saveRegistrationFields(sql: Db, editionId: number, fields: RegistrationField[]) {
  await sql.begin(async (tx) => {
    await tx`delete from public.registration_fields where edition_id = ${editionId}`;
    for (const [i, f] of fields.entries()) {
      await tx`
        insert into public.registration_fields (edition_id, key, kind, label, help, required, link_url, link_text, sort_order)
        values (${editionId}, ${f.key}, ${f.kind}, ${f.label}, ${f.help}, ${f.required}, ${f.linkUrl}, ${f.linkText}, ${i})
      `;
    }
  });
}

/**
 * What a person has already entered for an edition, ready to fill the form again. Callers pass
 * the signed-in member's id, never one from the request.
 */
export async function getRegistration(
  sql: Db,
  userId: string,
  editionId: number,
  fields: RegistrationField[],
): Promise<RegistrationInput> {
  const input = blankRegistration(fields);
  const [profile] = await sql<{ firstName: string | null; lastName: string | null }[]>`
    select first_name as "firstName", last_name as "lastName" from public.profiles where id = ${userId}
  `;
  input.firstName = profile?.firstName ?? "";
  input.lastName = profile?.lastName ?? "";

  const rows = await sql<{ question: string; answer: string }[]>`
    select question, answer from public.registration_answers
    where profile_id = ${userId} and edition_id = ${editionId}
  `;
  const byKey = new Map(rows.map((row) => [row.question, row.answer]));
  for (const f of fields) {
    if (f.kind === "checkbox") input.answers[f.key] = byKey.has(f.key);
    else if (isAnswered(f.kind)) input.answers[f.key] = byKey.get(f.key) ?? "";
  }
  return input;
}

/** How far the signed-in member has got with registering, or null before their first save. */
export async function getProgress(sql: Db, userId: string, editionId: number): Promise<RegistrationProgress | null> {
  const [row] = await sql<{ tierId: string | null; questionsSaved: boolean }[]>`
    select tier_id as "tierId", questions_saved_at is not null as "questionsSaved"
    from public.registrations where profile_id = ${userId} and edition_id = ${editionId}
  `;
  return row ? { tierId: row.tierId === null ? null : Number(row.tierId), questionsSaved: row.questionsSaved } : null;
}

/**
 * The member's contact details from the latest earlier edition they answered each in, to fill in
 * for them to check. Only text: boxes, such as agreements, are ticked afresh each edition.
 */
export async function getEarlierContact(
  sql: Db,
  userId: string,
  editionId: number,
  fields: RegistrationField[],
): Promise<Record<string, string>> {
  const keys = splitFields(fields).contact.filter((f) => f.kind === "short" || f.kind === "long").map((f) => f.key);
  if (!keys.length) return {};
  const rows = await sql<{ question: string; answer: string }[]>`
    select distinct on (a.question) a.question, a.answer
    from public.registration_answers a
    join public.editions e on e.id = a.edition_id
    where a.profile_id = ${userId} and a.question = any(${keys})
      and e.year < (select year from public.editions where id = ${editionId})
    order by a.question, e.year desc
  `;
  return Object.fromEntries(rows.map((row) => [row.question, row.answer]));
}

/** Records the contact step as saved. */
export async function startRegistration(sql: Db, userId: string, editionId: number) {
  await sql`
    insert into public.registrations (profile_id, edition_id) values (${userId}, ${editionId})
    on conflict (profile_id, edition_id) do update set updated_at = now()
  `;
}

/** Records the tier chosen, if the edition has any. */
export async function saveTierChoice(sql: Db, userId: string, editionId: number, tierId: number | null) {
  await sql`
    insert into public.registrations (profile_id, edition_id, tier_id)
    values (${userId}, ${editionId}, ${tierId})
    on conflict (profile_id, edition_id) do update set tier_id = excluded.tier_id, updated_at = now()
  `;
}

/** Records the questions step as saved. */
export async function markQuestionsSaved(sql: Db, userId: string, editionId: number) {
  await sql`
    update public.registrations
    set questions_saved_at = coalesce(questions_saved_at, now()), updated_at = now()
    where profile_id = ${userId} and edition_id = ${editionId}
  `;
}

/**
 * Saves checked answers for the signed-in member: names on the profile, the rest as answers.
 * `fields` is the page of the form being saved, so the other page's answers stay as they are.
 * An answer keeps the time it was first given, so a ticked box records when the person agreed.
 * Answers to this form's fields that were cleared are removed; answers to fields admins have
 * since removed from the form stay.
 */
export async function saveRegistration(
  sql: Db,
  userId: string,
  editionId: number,
  values: RegistrationValues,
  fields: RegistrationField[],
) {
  const rows = [
    ...Object.entries(values.answers).map(([question, answer]) => ({ question, answer })),
    ...values.checked.map((question) => ({ question, answer: "yes" })),
  ];
  const kept = rows.map((row) => row.question);
  const onForm = fields.filter((f) => isAnswered(f.kind)).map((f) => f.key);

  await sql.begin(async (tx) => {
    await tx`
      update public.profiles
      set first_name = ${values.firstName}, last_name = ${values.lastName}, updated_at = now()
      where id = ${userId}
    `;
    await tx`
      delete from public.registration_answers
      where profile_id = ${userId} and edition_id = ${editionId}
        and question = any(${onForm}) and question <> all(${kept})
    `;
    for (const row of rows) {
      await tx`
        insert into public.registration_answers (profile_id, edition_id, question, answer)
        values (${userId}, ${editionId}, ${row.question}, ${row.answer})
        on conflict (profile_id, edition_id, question) do update
        set answer = excluded.answer,
            updated_at = case when registration_answers.answer = excluded.answer
                              then registration_answers.updated_at else now() end
      `;
    }
  });
}
