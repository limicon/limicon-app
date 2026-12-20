/**
 * Reading and saving the forms admins make from scratch (app/lib/custom-forms.ts) and members'
 * answers to them. Nothing here checks who is asking: admin callers check the `settings`
 * privilege first, and the members' page is open only to the Members area.
 */
import { customFormSlug } from "~/lib/custom-forms";
import type { Db } from "~/lib/db.server";
import { CUSTOM, readAdditions, storedAnswers, type AddedAnswer, type FormAdditions } from "~/lib/form-builder";

export type CustomForm = {
  id: string;
  slug: string;
  title: string;
  intro: string;
  additions: FormAdditions;
  /** Whether members see it: on Home, and at its address. */
  shown: boolean;
  updatedAt: Date;
  updatedBy: string | null;
  responses: number;
};

export type CustomFormResponse = { id: string; name: string | null; email: string | null; createdAt: Date; answers: AddedAnswer[] };

/** Every form made from scratch, oldest first, with how many answers each has. */
export async function listCustomForms(sql: Db): Promise<CustomForm[]> {
  const rows = await sql<(Omit<CustomForm, "additions"> & { additions: unknown })[]>`
    select f.id, f.slug, f.title, f.intro, f.additions, f.shown, f.updated_at as "updatedAt",
           coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), u.email) as "updatedBy",
           (select count(*)::int from public.custom_form_responses r where r.form_id = f.id) as responses
    from public.custom_forms f
    left join public.profiles p on p.id = f.updated_by
    left join auth.users u on u.id = p.id
    order by f.created_at, f.slug
  `;
  return rows.map((row) => ({ ...row, additions: readAdditions(CUSTOM, row.additions) }));
}

export async function getCustomForm(sql: Db, slug: string): Promise<CustomForm | null> {
  return (await listCustomForms(sql)).find((form) => form.slug === slug) ?? null;
}

/** Adds an empty, hidden form with this title and text, and returns its slug. */
export async function addCustomForm(sql: Db, title: string, intro: string, by: string): Promise<string> {
  for (let attempt = 1; attempt <= 100; attempt++) {
    const slug = customFormSlug(title, attempt);
    const added = await sql`
      insert into public.custom_forms (slug, title, intro, shown, updated_by)
      values (${slug}, ${title}, ${intro}, false, ${by})
      on conflict (slug) do nothing
      returning slug
    `;
    if (added.length) return slug;
  }
  throw new Error("No free address for this form's title");
}

/**
 * Replaces the form's title, text, questions and whether members see it. Its address stays, so
 * shared links work again whenever it's shown.
 */
export async function saveCustomForm(
  sql: Db,
  id: string,
  details: { title: string; intro: string; shown: boolean },
  additions: FormAdditions,
  by: string,
) {
  await sql`
    update public.custom_forms
    set title = ${details.title}, intro = ${details.intro}, additions = ${sql.json(additions as never)},
        shown = ${details.shown}, updated_by = ${by}, updated_at = now()
    where id = ${id}
  `;
}

/** Deletes the form if nobody has answered it yet. Returns whether it was deleted. */
export async function deleteCustomForm(sql: Db, id: string): Promise<boolean> {
  const deleted = await sql`
    delete from public.custom_forms f
    where f.id = ${id} and not exists (select 1 from public.custom_form_responses r where r.form_id = f.id)
    returning f.id
  `;
  return deleted.length > 0;
}

export async function addCustomFormResponse(sql: Db, formId: string, profileId: string, answers: AddedAnswer[]) {
  await sql`
    insert into public.custom_form_responses (form_id, profile_id, answers)
    values (${formId}, ${profileId}, ${sql.json(answers as never)})
  `;
}

/** The form's answers, newest first, with who sent each. */
export async function listCustomFormResponses(sql: Db, formId: string): Promise<CustomFormResponse[]> {
  const rows = await sql<{ id: string; name: string | null; email: string | null; createdAt: Date; answers: unknown }[]>`
    select r.id, nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '') as name, u.email,
           r.created_at as "createdAt", r.answers
    from public.custom_form_responses r
    left join public.profiles p on p.id = r.profile_id
    left join auth.users u on u.id = p.id
    where r.form_id = ${formId}
    order by r.created_at desc, r.id
  `;
  return rows.map((row) => ({ ...row, answers: storedAnswers(row.answers) }));
}
