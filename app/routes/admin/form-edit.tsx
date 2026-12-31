import { Fragment, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, dangerButton, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { blankSection, moved, QuestionList, SectionEditor } from "~/components/form-builder-editor";
import { BuiltInQuestionBox, BuiltInTextBox } from "~/components/form-question-box";
import { ShareFormButton } from "~/components/share-form-button";
import { ShowFormField } from "~/components/show-form-field";
import { servicesContext } from "~/context";
import { blocksOf } from "~/lib/form-blocks";
import { checkAdditions, conditionSources, editorGroups, kindsFor, type FormAdditions, type SlotAdditions } from "~/lib/form-builder";
import { isRequired, requiredToggles } from "~/lib/form-required";
import {
  checkWordingForm,
  FORMS,
  goneItems,
  isDeletable,
  isFormId,
  readShown,
  wordingFor,
  type Wording,
  type WordingItem,
} from "~/lib/form-wording";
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
  // Deleted questions, with the hints and choices that went with them, leave the editor for good. An
  // optional question that's only hidden stays, marked Hidden.
  const gone = goneItems(id, additions.hidden);
  const removed = (item: WordingItem) => gone.has(item.key) && !item.hideable;
  const deletes = form.deletable !== undefined;
  const toggles = new Set(requiredToggles(id));
  const setValue = (key: string, value: string) => setValues((all) => ({ ...all, [key]: value }));
  const deleteSection = (slot: string) => setAdditions((all) => ({ ...all, deletedSections: [...(all.deletedSections ?? []), slot] }));

  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title={`Edit ${form.title}`}>
            <p>
              {deletes ? (
                <>
                  Reword any question, hint or choice, delete questions, and add your own questions and sections. An
                  added section can show only after a particular answer, as in Google Forms. Built-in questions stay
                  where they are, and “{values.description ?? "What happened?"}” can't be deleted, because without it
                  there's no report. Reports already sent keep every answer and the wording they answered.
                </>
              ) : id === "contact" || id === "co-creation" ? (
                <>
                  Reword any question or hint, and add your own questions and sections. An added section can show
                  only after a particular answer. The built-in questions stay where they are
                  {id === "contact" ? ", and so do its subjects, because the team inbox sorts letters by them. Answers to your questions arrive at the end of the letter." : ". Answers people already gave keep the wording they answered."}
                </>
              ) : (
                <>
                  Reword any question, hint or choice, hide optional questions, and add your own questions and
                  sections. An added section can show only after a particular answer, as in Google Forms. Built-in
                  questions stay where they are, because the app acts on their answers. Answers people already gave
                  keep the wording they answered.
                </>
              )} <Link to={`/admin/forms/${id}/preview`} className="underline">View the form</Link> as{" "}
              {id === "contact" ? "visitors see it." : "members see it."}
            </p>
          </PageHeading>
        </div>
        <div className="mb-6">
          <ShareFormButton title={form.title} path={form.memberPath} kind={id === "contact" ? "contact" : "form"} />
        </div>
      </div>
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="mb-4 rounded-lg border border-[#B3261E] p-3 font-medium text-[#B3261E] dark:text-[#F2B8B5]">
          {errors.form ?? "The form isn't saved yet. Fix what's marked below."}
        </p>
      )}
      <Form method="post" className="grid gap-6">
        <input type="hidden" name="additions" value={JSON.stringify(additions)} />
        {/* Every piece of wording is posted from here, so a box that's closed keeps what was typed in it. */}
        {form.sections.flatMap((section) => section.items).map((item, index) => (
          <input key={`${index}-${item.key}`} type="hidden" name={item.key} value={values[item.key] ?? item.text} />
        ))}
        {form.whenShown ? (
          <ShowFormField title={form.title} whenShown={form.whenShown} shown={shown} onChange={setShown} />
        ) : id === "host-session" && (
          <p className={card}>
            Members always see this form. The <Link to="/admin/limicon/settings" className="underline">Turn Host a Session form on</Link>{" "}
            switch under Limicon Events → Settings decides whether they can use it to host a new session.
          </p>
        )}
        {editorGroups(id, additions).map((group) => {
          const first = group.sections[0]!;
          const lastSlot = group.sections.at(-1)!.slot;
          const added = lastSlot ? slotOf(lastSlot) : null;
          const firstHeading = values[`${first.slot}.heading`] ?? first.heading.replace(/ \(.*\)$/, "");
          return (
            <div key={first.heading} className="grid gap-6">
              <section className={`${card} grid gap-4`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h2 className="text-xl font-semibold">{group.heading ?? "Questions"}</h2>
                  {group.heading && first.memberHeading && first.slot && (
                    <button
                      type="button"
                      onClick={() =>
                        confirm(
                          `Delete the section “${firstHeading}”? Members stop seeing its heading once you save the form. Its questions stay where they are, under the section before.`,
                        ) && deleteSection(first.slot!)
                      }
                      aria-label={`Delete the section “${firstHeading}”`}
                      className={dangerButton}
                    >
                      Delete section
                    </button>
                  )}
                </div>
                {group.sections.map((section) => (
                  <Fragment key={section.heading}>
                    {blocksOf(id, section.items).map((block) => {
                      if (block.type === "text") {
                        const item = block.item;
                        if (removed(item) || (item.label === "Section heading" && (section !== first || !group.heading))) return null;
                        return (
                          <BuiltInTextBox
                            key={item.key}
                            item={item}
                            value={values[item.key] ?? item.text}
                            error={errors[item.key]}
                            hidden={additions.hidden.includes(item.key)}
                            onChange={(value) => setValue(item.key, value)}
                          />
                        );
                      }
                      const { question } = block;
                      if (removed(question)) return null;
                      return (
                        <BuiltInQuestionBox
                          key={question.key}
                          block={block}
                          values={values}
                          errors={errors}
                          onChange={setValue}
                          required={isRequired(id, additions, question.key)}
                          onRequired={
                            toggles.has(question.key)
                              ? (needed) => setAdditions((all) => ({ ...all, required: { ...all.required, [question.key]: needed } }))
                              : undefined
                          }
                          hidden={additions.hidden.includes(question.key)}
                          onHide={question.hideable ? (hide) => setHidden(question.key, hide) : undefined}
                          onDelete={isDeletable(id, question.key) ? () => setHidden(question.key, true) : undefined}
                        />
                      );
                    })}
                    {section.slot && (
                      <QuestionList
                        kinds={kindsFor(id)}
                        questions={slotOf(section.slot).questions}
                        errors={errors}
                        onChange={(questions) => setSlot(section.slot!, (now) => ({ ...now, questions }))}
                      />
                    )}
                  </Fragment>
                ))}
              </section>
              {lastSlot &&
                added &&
                added.sections.map((addedSection, index) => (
                  <SectionEditor
                    kinds={kindsFor(id)}
                    key={addedSection.id}
                    section={addedSection}
                    sources={conditionSources(id, additions, values, lastSlot, index)}
                    errors={errors}
                    first={index === 0}
                    last={index === added.sections.length - 1}
                    onChange={(change) =>
                      setSlot(lastSlot, (now) => ({ ...now, sections: now.sections.map((s) => (s.id === addedSection.id ? { ...s, ...change } : s)) }))
                    }
                    onMove={(by) => setSlot(lastSlot, (now) => ({ ...now, sections: moved(now.sections, index, by) }))}
                    onRemove={() => setSlot(lastSlot, (now) => ({ ...now, sections: now.sections.filter((s) => s.id !== addedSection.id) }))}
                  />
                ))}
              {lastSlot && (
                <div>
                  <button type="button" onClick={() => setSlot(lastSlot, (now) => ({ ...now, sections: [...now.sections, blankSection()] }))} className={secondaryButton}>
                    {group.heading ? `+ Add a section after “${firstHeading}”` : "+ Add a section"}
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
