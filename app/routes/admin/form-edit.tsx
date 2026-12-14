import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, FieldError, inputClass, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { blankSection, moved, QuestionList, SectionEditor } from "~/components/form-builder-editor";
import { ShareFormButton } from "~/components/share-form-button";
import { ShowFormField } from "~/components/show-form-field";
import { servicesContext } from "~/context";
import { checkAdditions, conditionSources, type FormAdditions, type SlotAdditions } from "~/lib/form-builder";
import { checkWordingForm, FORMS, isFormId, readShown, WORDING_MAX, wordingFor, type Wording, type WordingItem } from "~/lib/form-wording";
import { getMemberForm, saveMemberForm } from "~/lib/form-wording.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/form-edit";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Edit ${loaderData ? FORMS[loaderData.id].title : "form"} · Admin · Limicon` }];
}

function formId(value: string | undefined) {
  if (!isFormId(value)) throw data("Not found", { status: 404 });
  return value;
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const id = formId(params.form);
  return { id, ...(await getMemberForm(context.get(servicesContext).db(), id)) };
}

export async function action({ context, params, request }: Route.ActionArgs) {
  const id = formId(params.form);
  const services = context.get(servicesContext);
  const form = await request.formData();
  const wording = checkWordingForm(id, form);
  // A section's condition is checked against the wording being saved.
  const added = checkAdditions(id, form.get("additions"), wording.ok ? wordingFor(id, wording.changed) : wording.input);
  if (!wording.ok || !added.ok) {
    return data(
      {
        input: wording.ok ? wordingFor(id, wording.changed) : wording.input,
        errors: { ...(wording.ok ? {} : wording.errors), ...(added.ok ? {} : added.errors) },
        additions: added.ok ? added.additions : added.input,
      },
      { status: 400 },
    );
  }
  await saveMemberForm(services.db(), id, wording.changed, added.additions, services.viewer!.userId, readShown(form));
  throw redirect(`/admin/forms?saved=${id}`);
}

/**
 * A form, section by section in the form's own order. Admins reword its built-in questions and
 * hide the optional ones, and add their own questions to each section and sections after it, which
 * can show only after a particular answer. Saving replaces what members see; Cancel leaves it.
 */
export default function AdminFormEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { id } = loaderData;
  const form = FORMS[id];
  const [values, setValues] = useState<Wording>(actionData?.input ?? loaderData.wording);
  const [additions, setAdditions] = useState<FormAdditions>(actionData?.additions ?? loaderData.additions);
  const [shown, setShown] = useState(loaderData.shown);
  const errors: Record<string, string> = actionData?.errors ?? {};
  const busy = useNavigation().state !== "idle";

  const slotOf = (slot: string): SlotAdditions => additions.slots[slot] ?? { questions: [], sections: [] };
  const setSlot = (slot: string, change: (now: SlotAdditions) => SlotAdditions) =>
    setAdditions((all) => ({ ...all, slots: { ...all.slots, [slot]: change(all.slots[slot] ?? { questions: [], sections: [] }) } }));
  const setHidden = (key: string, hide: boolean) =>
    setAdditions((all) => ({ ...all, hidden: hide ? [...all.hidden, key] : all.hidden.filter((k) => k !== key) }));

  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title={`Edit ${form.title}`}>
            <p>
              Reword any question, hint or choice, hide optional questions, and add your own questions and sections.
              An added section can show only after a particular answer, as in Google Forms. Built-in questions stay
              where they are, because the app acts on their answers. Answers people already gave keep the wording they
              answered. <Link to={`/admin/forms/${id}/preview`} className="underline">View the form</Link> as members
              see it.
            </p>
          </PageHeading>
        </div>
        <div className="mb-6">
          <ShareFormButton title={form.title} path={form.memberPath} />
        </div>
      </div>
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="mb-4 rounded border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          {errors.form ?? "The form isn't saved yet. Fix what's marked below."}
        </p>
      )}
      <Form method="post" className="grid gap-6">
        <input type="hidden" name="additions" value={JSON.stringify(additions)} />
        {form.whenShown ? (
          <ShowFormField title={form.title} whenShown={form.whenShown} shown={shown} onChange={setShown} />
        ) : (
          <p className={card}>
            Members always see this form. The <Link to="/admin/settings" className="underline">Turn Host a Session form on</Link>{" "}
            switch in Settings decides whether they can use it to host a new session.
          </p>
        )}
        {form.sections.map((section) => {
          const slot = section.slot;
          const added = slot ? slotOf(slot) : null;
          return (
            <div key={section.heading} className="grid gap-6">
              <section className={`${card} grid gap-5`}>
                <h2 className="text-xl font-semibold">{section.heading}</h2>
                {section.items.map((item) => (
                  <WordingField
                    key={item.key}
                    item={item}
                    value={values[item.key] ?? item.text}
                    hidden={additions.hidden.includes(item.key)}
                    error={errors[item.key]}
                    onChange={(value) => setValues((all) => ({ ...all, [item.key]: value }))}
                    onHide={(hide) => setHidden(item.key, hide)}
                  />
                ))}
                {slot && added && (
                  <QuestionList
                    title="Questions you added to this section"
                    questions={added.questions}
                    errors={errors}
                    onChange={(questions) => setSlot(slot, (now) => ({ ...now, questions }))}
                  />
                )}
              </section>
              {slot &&
                added &&
                added.sections.map((addedSection, index) => (
                  <SectionEditor
                    key={addedSection.id}
                    section={addedSection}
                    sources={conditionSources(id, additions, values, slot, index)}
                    errors={errors}
                    first={index === 0}
                    last={index === added.sections.length - 1}
                    onChange={(change) =>
                      setSlot(slot, (now) => ({ ...now, sections: now.sections.map((s) => (s.id === addedSection.id ? { ...s, ...change } : s)) }))
                    }
                    onMove={(by) => setSlot(slot, (now) => ({ ...now, sections: moved(now.sections, index, by) }))}
                    onRemove={() => setSlot(slot, (now) => ({ ...now, sections: now.sections.filter((s) => s.id !== addedSection.id) }))}
                  />
                ))}
              {slot && (
                <div>
                  <button type="button" onClick={() => setSlot(slot, (now) => ({ ...now, sections: [...now.sections, blankSection()] }))} className={secondaryButton}>
                    + Add a section after “{section.heading.replace(/ \(.*\)$/, "")}”
                  </button>
                </div>
              )}
            </div>
          );
        })}
        <div className="flex flex-wrap gap-3 border-t border-brand-e2e8e9 pt-4 dark:border-brand-24363b">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save form"}</button>
          <Link to="/admin/forms" className={`${secondaryButton} py-2`}>Cancel</Link>
        </div>
      </Form>
    </>
  );
}

function WordingField({
  item,
  value,
  hidden,
  error,
  onChange,
  onHide,
}: {
  item: WordingItem;
  value: string;
  hidden: boolean;
  error?: string;
  onChange: (value: string) => void;
  onHide: (hide: boolean) => void;
}) {
  const id = `wording-${item.key.replaceAll(".", "-")}`;
  const changed = value.trim() !== item.text;
  const invalid = error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};
  const isChoice = item.label === "Choice";
  return (
    <div className={isChoice ? "pl-4 sm:pl-8" : undefined}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <label htmlFor={id} className="block text-sm font-medium">
          {item.label}
          {changed && <span className="ml-2 rounded-full bg-[#F9DCBD] px-2 py-0.5 text-xs font-semibold text-[#5A3612]">Changed</span>}
          {hidden && <span className="ml-2 rounded-full bg-brand-e2e8e9 px-2 py-0.5 text-xs font-semibold text-brand-24363b">Hidden</span>}
        </label>
        {item.hideable && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={hidden} onChange={(event) => onHide(event.target.checked)} className="size-4" />
            Hide from members
          </label>
        )}
      </div>
      {item.long ? (
        <textarea
          id={id}
          name={item.key}
          rows={Math.min(6, Math.max(2, Math.ceil(value.length / 90)))}
          maxLength={WORDING_MAX}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} mt-1 ${hidden ? "opacity-60" : ""}`}
          {...invalid}
        />
      ) : (
        <input
          id={id}
          name={item.key}
          maxLength={WORDING_MAX}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} mt-1 ${hidden ? "opacity-60" : ""}`}
          {...invalid}
        />
      )}
      <FieldError id={`${id}-error`} message={error} />
      {changed && (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 text-sm">
          <span className="opacity-80">Original: {item.text}</span>
          <button type="button" onClick={() => onChange(item.text)} className="font-semibold underline">Use the original</button>
        </p>
      )}
    </div>
  );
}
