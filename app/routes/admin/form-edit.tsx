import { useId, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, dangerButton, FieldError, inputClass, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import {
  ADDED_KINDS,
  ADDED_LIMITS,
  checkAdditions,
  conditionSources,
  hasChoices,
  newId,
  type AddedKind,
  type AddedQuestion,
  type AddedSection,
  type FormAdditions,
  type SlotAdditions,
} from "~/lib/form-builder";
import { checkWordingForm, FORMS, isFormId, WORDING_MAX, wordingFor, type Wording, type WordingItem } from "~/lib/form-wording";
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
  await saveMemberForm(services.db(), id, wording.changed, added.additions, services.viewer!.userId);
  throw redirect(`/admin/forms?saved=${id}`);
}

const blankQuestion = (kind: AddedKind): AddedQuestion => ({
  id: newId(),
  kind,
  label: "",
  help: "",
  required: false,
  options: hasChoices(kind) ? [{ key: newId(), label: "" }] : [],
});

const blankSection = (): AddedSection => ({ id: newId(), heading: "", intro: "", showIf: null, questions: [] });

function moved<T>(list: T[], index: number, by: -1 | 1): T[] {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + by, 0, item!);
  return next;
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
        <div className="flex flex-wrap gap-3 border-t border-[#E2E8E9] pt-4 dark:border-[#24363B]">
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
          {hidden && <span className="ml-2 rounded-full bg-[#E2E8E9] px-2 py-0.5 text-xs font-semibold text-[#24363B]">Hidden</span>}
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

/** Added questions in order, with a button to add another of a chosen kind. */
function QuestionList({
  title,
  questions,
  errors,
  onChange,
}: {
  title: string;
  questions: AddedQuestion[];
  errors: Record<string, string>;
  onChange: (questions: AddedQuestion[]) => void;
}) {
  const [kind, setKind] = useState<AddedKind>("short");
  const pickerId = useId();
  return (
    <div className="grid gap-3 border-t border-[#E2E8E9] pt-4 dark:border-[#24363B]">
      {questions.length > 0 && <h3 className="font-semibold">{title}</h3>}
      {questions.map((question, index) => (
        <QuestionEditor
          key={question.id}
          question={question}
          errors={errors}
          first={index === 0}
          last={index === questions.length - 1}
          onChange={(change) => onChange(questions.map((q) => (q.id === question.id ? { ...q, ...change } : q)))}
          onMove={(by) => onChange(moved(questions, index, by))}
          onRemove={() => onChange(questions.filter((q) => q.id !== question.id))}
        />
      ))}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={pickerId} className="block text-sm font-medium">New question</label>
          <select id={pickerId} value={kind} onChange={(event) => setKind(event.target.value as AddedKind)} className={`${inputClass} mt-1`}>
            {ADDED_KINDS.map((k) => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={() => onChange([...questions, blankQuestion(kind)])} className={secondaryButton}>
          + Add a question
        </button>
      </div>
    </div>
  );
}

function QuestionEditor({
  question,
  errors,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  question: AddedQuestion;
  errors: Record<string, string>;
  first: boolean;
  last: boolean;
  onChange: (change: Partial<AddedQuestion>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const id = (part: string) => `q-${question.id}-${part}`;
  const err = (part: string) => errors[`${question.id}.${part}`];
  const invalid = (part: string) => (err(part) ? { "aria-invalid": true, "aria-describedby": `${id(part)}-error` } : {});
  const choices = hasChoices(question.kind);
  const name = question.label || "Untitled question";
  const setKind = (kind: AddedKind) =>
    onChange({
      kind,
      required: kind === "text" ? false : question.required,
      options: hasChoices(kind) ? (question.options.length ? question.options : [{ key: newId(), label: "" }]) : [],
    });

  return (
    <div className="grid gap-3 rounded-lg border border-l-4 border-[#C9DADC] border-l-[#8CC7D3] p-4 dark:border-[#24363B] dark:border-l-[#8CC7D3]">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={id("kind")} className="block text-sm font-medium">Kind</label>
          <select id={id("kind")} value={question.kind} onChange={(event) => setKind(event.target.value as AddedKind)} className={`${inputClass} mt-1`}>
            {ADDED_KINDS.map((k) => (
              <option key={k.value} value={k.value}>{k.label}</option>
            ))}
          </select>
        </div>
        {question.kind !== "text" && (
          <label className="flex items-center gap-2 pb-2">
            <input type="checkbox" checked={question.required} onChange={(event) => onChange({ required: event.target.checked })} className="size-4" />
            Needs an answer
          </label>
        )}
        <div className="ml-auto flex gap-1">
          <button type="button" onClick={() => onMove(-1)} disabled={first} aria-label={`Move “${name}” up`} className={`${secondaryButton} disabled:opacity-40`}>↑</button>
          <button type="button" onClick={() => onMove(1)} disabled={last} aria-label={`Move “${name}” down`} className={`${secondaryButton} disabled:opacity-40`}>↓</button>
          <button
            type="button"
            onClick={() => confirm(`Remove the question “${name}”? Answers already given keep it.`) && onRemove()}
            className={dangerButton}
          >
            Remove
          </button>
        </div>
      </div>
      <div>
        <label htmlFor={id("label")} className="block text-sm font-medium">{question.kind === "text" ? "Text" : "Question"}</label>
        <textarea
          id={id("label")}
          rows={question.kind === "text" ? 3 : 1}
          maxLength={ADDED_LIMITS.label}
          value={question.label}
          onChange={(event) => onChange({ label: event.target.value })}
          className={`${inputClass} mt-1`}
          {...invalid("label")}
        />
        <FieldError id={`${id("label")}-error`} message={err("label")} />
      </div>
      {question.kind !== "text" && (
        <div>
          <label htmlFor={id("help")} className="block text-sm font-medium">Hint under it <span className="font-normal">(optional)</span></label>
          <input
            id={id("help")}
            maxLength={ADDED_LIMITS.help}
            value={question.help}
            onChange={(event) => onChange({ help: event.target.value })}
            className={`${inputClass} mt-1`}
            {...invalid("help")}
          />
          <FieldError id={`${id("help")}-error`} message={err("help")} />
        </div>
      )}
      {choices && (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Choices</legend>
          {question.options.map((option, index) => {
            const optionId = `o-${option.key}`;
            const optionError = errors[`${option.key}.label`];
            return (
              <div key={option.key}>
                <div className="flex items-center gap-2">
                  <span aria-hidden className="w-5 text-center opacity-60">{question.kind === "many" ? "☐" : question.kind === "one" ? "○" : `${index + 1}.`}</span>
                  <input
                    id={optionId}
                    aria-label={`Choice ${index + 1}`}
                    maxLength={ADDED_LIMITS.option}
                    value={option.label}
                    onChange={(event) => onChange({ options: question.options.map((o) => (o.key === option.key ? { ...o, label: event.target.value } : o)) })}
                    className={`${inputClass} flex-1`}
                    {...(optionError ? { "aria-invalid": true, "aria-describedby": `${optionId}-error` } : {})}
                  />
                  <button
                    type="button"
                    onClick={() => onChange({ options: moved(question.options, index, -1) })}
                    disabled={index === 0}
                    aria-label={`Move choice ${index + 1} up`}
                    className={`${secondaryButton} disabled:opacity-40`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ options: question.options.filter((o) => o.key !== option.key) })}
                    aria-label={`Remove choice ${index + 1}`}
                    className={dangerButton}
                  >
                    ✕
                  </button>
                </div>
                <FieldError id={`${optionId}-error`} message={optionError} />
              </div>
            );
          })}
          <FieldError id={`${id("options")}-error`} message={err("options")} />
          <div>
            <button
              type="button"
              disabled={question.options.length >= ADDED_LIMITS.options}
              onClick={() => onChange({ options: [...question.options, { key: newId(), label: "" }] })}
              className={secondaryButton}
            >
              + Add a choice
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}

/** An added section: its heading and text, when it shows, and its questions. */
function SectionEditor({
  section,
  sources,
  errors,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  section: AddedSection;
  sources: ReturnType<typeof conditionSources>;
  errors: Record<string, string>;
  first: boolean;
  last: boolean;
  onChange: (change: Partial<AddedSection>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const id = (part: string) => `s-${section.id}-${part}`;
  const err = (part: string) => errors[`${section.id}.${part}`];
  const invalid = (part: string) => (err(part) ? { "aria-invalid": true, "aria-describedby": `${id(part)}-error` } : {});
  const source = section.showIf ? sources.find((s) => s.field === section.showIf!.field) : undefined;
  const name = section.heading || "Untitled section";

  return (
    <section className={`${card} grid gap-5 border-2 border-dashed border-[#8CC7D3]`} aria-label={`Added section: ${name}`}>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-semibold tracking-wide uppercase opacity-80">Added section</p>
        <div className="ml-auto flex gap-1">
          <button type="button" onClick={() => onMove(-1)} disabled={first} aria-label={`Move “${name}” up`} className={`${secondaryButton} disabled:opacity-40`}>↑</button>
          <button type="button" onClick={() => onMove(1)} disabled={last} aria-label={`Move “${name}” down`} className={`${secondaryButton} disabled:opacity-40`}>↓</button>
          <button
            type="button"
            onClick={() => confirm(`Remove the section “${name}” and its questions? Answers already given keep them.`) && onRemove()}
            className={dangerButton}
          >
            Remove section
          </button>
        </div>
      </div>
      <div>
        <label htmlFor={id("heading")} className="block text-sm font-medium">Section heading</label>
        <input
          id={id("heading")}
          maxLength={ADDED_LIMITS.heading}
          value={section.heading}
          onChange={(event) => onChange({ heading: event.target.value })}
          className={`${inputClass} mt-1`}
          {...invalid("heading")}
        />
        <FieldError id={`${id("heading")}-error`} message={err("heading")} />
      </div>
      <div>
        <label htmlFor={id("intro")} className="block text-sm font-medium">Text under the heading <span className="font-normal">(optional)</span></label>
        <textarea
          id={id("intro")}
          rows={2}
          maxLength={ADDED_LIMITS.intro}
          value={section.intro}
          onChange={(event) => onChange({ intro: event.target.value })}
          className={`${inputClass} mt-1`}
          {...invalid("intro")}
        />
        <FieldError id={`${id("intro")}-error`} message={err("intro")} />
      </div>
      <fieldset className="grid gap-2 rounded-lg bg-[#F4F7F7] p-4 dark:bg-[#0F1C1E]" aria-describedby={err("showIf") ? `${id("showIf")}-error` : undefined}>
        <legend className="sr-only">When to show this section</legend>
        <label htmlFor={id("showIf")} className="block text-sm font-medium">Show this section</label>
        <select
          id={id("showIf")}
          value={section.showIf?.field ?? ""}
          onChange={(event) => onChange({ showIf: event.target.value ? { field: event.target.value, values: [] } : null })}
          className={`${inputClass} max-w-xl`}
        >
          <option value="">Always</option>
          {sources.map((s) => (
            <option key={s.field} value={s.field}>Only after an answer to: {s.label.length > 90 ? `${s.label.slice(0, 90)}…` : s.label}</option>
          ))}
          {section.showIf && !source && <option value={section.showIf.field}>A question that's gone</option>}
        </select>
        {sources.length === 0 && !section.showIf && (
          <p className="text-sm opacity-80">Add a multiple choice, checkboxes or dropdown question before this section to show it only after an answer.</p>
        )}
        {source && (
          <div className="grid gap-1 pt-1">
            <p className="text-sm font-medium">Show it when the answer is any of:</p>
            {source.options.map((option) => (
              <label key={option.value} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={section.showIf!.values.includes(option.value)}
                  onChange={(event) =>
                    onChange({
                      showIf: {
                        field: source.field,
                        values: event.target.checked
                          ? [...section.showIf!.values, option.value]
                          : section.showIf!.values.filter((v) => v !== option.value),
                      },
                    })
                  }
                  className="mt-0.5 size-4"
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        )}
        <FieldError id={`${id("showIf")}-error`} message={err("showIf")} />
      </fieldset>
      <QuestionList
        title="Questions in this section"
        questions={section.questions}
        errors={errors}
        onChange={(questions) => onChange({ questions })}
      />
    </section>
  );
}

