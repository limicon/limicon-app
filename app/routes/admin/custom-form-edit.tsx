import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, dangerButton, FieldError, inputClass, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { blankSection, moved, QuestionList, SectionEditor } from "~/components/form-builder-editor";
import { ShareFormButton } from "~/components/share-form-button";
import { ShowFormField } from "~/components/show-form-field";
import { servicesContext } from "~/context";
import {
  checkCustomFormDetails,
  CUSTOM_FORM_INTRO_MAX,
  CUSTOM_FORM_TITLE_MAX,
  CUSTOM_FORM_WHEN_SHOWN,
  customFormAdminPath,
  customFormPath,
  type CustomFormDetails,
} from "~/lib/custom-forms";
import { deleteCustomForm, getCustomForm, saveCustomForm } from "~/lib/custom-forms.server";
import { checkAdditions, conditionSources, CUSTOM, CUSTOM_SLOT, type FormAdditions, type SlotAdditions } from "~/lib/form-builder";
import { readShown } from "~/lib/form-wording";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/custom-form-edit";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Edit ${loaderData?.form.title ?? "form"} · Admin · Limicon` }];
}

async function findForm(context: Route.LoaderArgs["context"], slug: string) {
  const form = await getCustomForm(context.get(servicesContext).db(), slug);
  if (!form) throw data("Not found", { status: 404 });
  return form;
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { slug, title, intro, additions, shown, responses } = await findForm(context, params.slug);
  return { form: { slug, title, intro, additions, shown, responses } };
}

type Failed = { errors: Record<string, string>; details?: CustomFormDetails; additions?: FormAdditions };

/** Saves the form, or deletes it while nobody has answered it. */
export async function action({ context, params, request }: Route.ActionArgs) {
  const form = await findForm(context, params.slug);
  const services = context.get(servicesContext);
  const posted = await request.formData();
  if (posted.get("intent") === "delete") {
    if (!(await deleteCustomForm(services.db(), form.id))) {
      return data<Failed>({ errors: { form: "Members have answered this form, so it can't be deleted." } }, { status: 409 });
    }
    throw redirect(`/admin/forms?deleted=${encodeURIComponent(form.title)}`);
  }
  const details = checkCustomFormDetails(posted);
  // No wording here: an added section can depend only on added questions.
  const added = checkAdditions(CUSTOM, posted.get("additions"), {});
  if (!details.ok || !added.ok) {
    return data<Failed>(
      {
        details: details.ok ? details.value : details.input,
        errors: { ...(details.ok ? {} : details.errors), ...(added.ok ? {} : added.errors) },
        additions: added.ok ? added.additions : added.input,
      },
      { status: 400 },
    );
  }
  await saveCustomForm(services.db(), form.id, { ...details.value, shown: readShown(posted) }, added.additions, services.viewer!.userId);
  throw redirect(`/admin/forms?saved=${form.slug}`);
}

/**
 * A form made from scratch: its title, the text under it, and its questions and sections, which
 * can show only after a particular answer. Saving replaces what members see; Cancel leaves it.
 */
export default function AdminCustomFormEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { form } = loaderData;
  const [details, setDetails] = useState<CustomFormDetails>(actionData?.details ?? { title: form.title, intro: form.intro });
  const [additions, setAdditions] = useState<FormAdditions>(actionData?.additions ?? form.additions);
  const [shown, setShown] = useState(form.shown);
  const errors: Record<string, string> = actionData?.errors ?? {};
  const busy = useNavigation().state !== "idle";
  const main: SlotAdditions = additions.slots[CUSTOM_SLOT] ?? { questions: [], sections: [] };
  const setMain = (change: (now: SlotAdditions) => SlotAdditions) =>
    setAdditions((all) => ({ ...all, slots: { ...all.slots, [CUSTOM_SLOT]: change(all.slots[CUSTOM_SLOT] ?? { questions: [], sections: [] }) } }));

  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title={`Edit ${form.title}`}>
            <p>
              Add questions and sections, as in Google Forms. A section can show only after a particular answer. Answers
              people already gave keep the wording they answered.{" "}
              <Link to={customFormAdminPath(form.slug, "preview")} className="underline">View the form</Link> as members
              see it, or read its <Link to={customFormAdminPath(form.slug, "responses")} className="underline">responses</Link>.
            </p>
          </PageHeading>
        </div>
        <div className="mb-6">
          <ShareFormButton title={form.title} path={customFormPath(form.slug)} />
        </div>
      </div>
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="mb-4 rounded border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          {errors.form ?? "The form isn't saved yet. Fix what's marked below."}
        </p>
      )}
      <Form method="post" className="grid gap-6">
        <input type="hidden" name="additions" value={JSON.stringify(additions)} />
        <ShowFormField title={form.title} whenShown={CUSTOM_FORM_WHEN_SHOWN} shown={shown} onChange={setShown} />
        <section className={`${card} grid gap-5`}>
          <div>
            <label htmlFor="form-title" className="block text-sm font-medium">Title</label>
            <input
              id="form-title"
              name="title"
              maxLength={CUSTOM_FORM_TITLE_MAX}
              value={details.title}
              onChange={(event) => setDetails((now) => ({ ...now, title: event.target.value }))}
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? "form-title-error" : undefined}
              className={`${inputClass} mt-1 text-xl font-semibold`}
            />
            <FieldError id="form-title-error" message={errors.title} />
          </div>
          <div>
            <label htmlFor="form-intro" className="block text-sm font-medium">Text under the title <span className="font-normal">(optional)</span></label>
            <textarea
              id="form-intro"
              name="intro"
              rows={3}
              maxLength={CUSTOM_FORM_INTRO_MAX}
              value={details.intro}
              onChange={(event) => setDetails((now) => ({ ...now, intro: event.target.value }))}
              aria-invalid={errors.intro ? true : undefined}
              aria-describedby={errors.intro ? "form-intro-error" : undefined}
              className={`${inputClass} mt-1`}
            />
            <FieldError id="form-intro-error" message={errors.intro} />
          </div>
          <QuestionList title="Questions" questions={main.questions} errors={errors} onChange={(questions) => setMain((now) => ({ ...now, questions }))} />
        </section>
        {main.sections.map((section, index) => (
          <SectionEditor
            key={section.id}
            section={section}
            sources={conditionSources(CUSTOM, additions, {}, CUSTOM_SLOT, index)}
            errors={errors}
            first={index === 0}
            last={index === main.sections.length - 1}
            onChange={(change) => setMain((now) => ({ ...now, sections: now.sections.map((s) => (s.id === section.id ? { ...s, ...change } : s)) }))}
            onMove={(by) => setMain((now) => ({ ...now, sections: moved(now.sections, index, by) }))}
            onRemove={() => setMain((now) => ({ ...now, sections: now.sections.filter((s) => s.id !== section.id) }))}
          />
        ))}
        <div>
          <button type="button" onClick={() => setMain((now) => ({ ...now, sections: [...now.sections, blankSection()] }))} className={secondaryButton}>
            + Add a section
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-brand-e2e8e9 pt-4 dark:border-brand-24363b">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save form"}</button>
          <Link to="/admin/forms" className={`${secondaryButton} py-2`}>Cancel</Link>
          {form.responses === 0 && (
            <button
              type="submit"
              name="intent"
              value="delete"
              disabled={busy}
              onClick={(event) => {
                if (!confirm(`Delete the form “${form.title}”? Its link stops working.`)) event.preventDefault();
              }}
              className={`${dangerButton} ml-auto`}
            >
              Delete form
            </button>
          )}
        </div>
      </Form>
    </>
  );
}
