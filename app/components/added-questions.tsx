import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { AdminTagField } from "~/components/admin-tag-field";
import { boxLegend, card, inputClass } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import {
  addedField,
  ADDED_LIMITS,
  CUSTOM,
  headingShown,
  NO_ADDITIONS,
  valuesOf,
  visibility,
  type AddedAnswer,
  type AddedQuestion,
  type AddedSection,
  type BuilderId,
  type FormAdditions,
  type Taggable,
} from "~/lib/form-builder";
import { isRequired } from "~/lib/form-required";
import { goneItems } from "~/lib/form-wording";

/**
 * The questions and sections admins added to a members' form (app/lib/form-builder.ts), placed by
 * the form at the end of each built-in section and after it. An added section that depends on an
 * earlier answer shows as soon as that answer is chosen. While hidden it stays on the page,
 * disabled, so what was typed in it comes back if it shows again, and nothing in it is sent.
 */

type Context = {
  formId: BuilderId;
  additions: FormAdditions;
  saved: AddedAnswer[];
  errors: Record<string, string>;
  /** The built-in answers the form starts with, for which sections show before the page runs. */
  initial: Record<string, string | string[] | null | undefined | boolean>;
  /** Each question in its own card, as the feedback and incident forms do, or bare inside one. */
  cards: boolean;
  /** Who a Tag admins question suggests. */
  admins: readonly Taggable[];
};

const NO_ADMINS: readonly Taggable[] = [];

const AddedContext = createContext<Context>({
  formId: "harvest",
  additions: NO_ADDITIONS,
  saved: [],
  errors: {},
  initial: {},
  cards: true,
  admins: [],
});

export function AddedFormProvider({
  formId,
  additions,
  saved = [],
  errors = {},
  initial = {},
  cards = true,
  admins = NO_ADMINS,
  children,
}: Partial<Omit<Context, "formId" | "additions">> & { formId: BuilderId; additions: FormAdditions; children: React.ReactNode }) {
  const value = useMemo(
    () => ({ formId, additions, saved, errors, initial, cards, admins }),
    [formId, additions, saved, errors, initial, cards, admins],
  );
  return <AddedContext.Provider value={value}>{children}</AddedContext.Provider>;
}

/**
 * Whether members see the built-in text with this key: not when admins hid or deleted its question,
 * or every question it goes with (app/lib/form-wording.ts → `goneItems`).
 */
export function useShown() {
  const { formId, additions } = useContext(AddedContext);
  const gone = formId === CUSTOM ? new Set(additions.hidden) : goneItems(formId, additions.hidden);
  return (key: string) => !gone.has(key);
}

/** Whether a built-in question needs an answer, as the form comes or as admins chose. */
export function useRequired() {
  const { formId, additions } = useContext(AddedContext);
  return (key: string) => formId !== CUSTOM && isRequired(formId, additions, key);
}

/** Whether members see a built-in section's heading: not once admins deleted it. */
export function useHeadingShown() {
  const { formId, additions } = useContext(AddedContext);
  return (slot: string) => headingShown(formId, additions, slot);
}

/** The questions added at the end of a built-in section. */
export function AddedQuestions({ slot }: { slot: string }) {
  const { additions } = useContext(AddedContext);
  const questions = additions.slots[slot]?.questions ?? [];
  return (
    <>
      {questions.map((question) => (
        <Question key={question.id} question={question} />
      ))}
    </>
  );
}

/** The sections added after a built-in section, each shown when its condition holds. */
export function AddedSections({ slot, heading = "h2" }: { slot: string; heading?: "h2" | "legend" }) {
  const context = useContext(AddedContext);
  const sections = context.additions.slots[slot]?.sections ?? [];
  const marker = useRef<HTMLSpanElement>(null);
  const shown = useVisibility(marker);
  if (sections.length === 0) return null;
  return (
    <>
      <span ref={marker} hidden />
      {sections.map((section) => (
        <Section key={section.id} section={section} shown={shown.has(section.id)} heading={heading} />
      ))}
    </>
  );
}

/**
 * Which added sections show, worked out again whenever an answer in the form changes: on input,
 * and after the form's own controls re-render, such as the session form's type picker.
 */
function useVisibility(marker: React.RefObject<HTMLElement | null>) {
  const { formId, additions, saved, initial } = useContext(AddedContext);
  const [shown, setShown] = useState(() => visibility(formId, additions, valuesOf(initial, saved)));
  const update = () => {
    const form = marker.current?.closest("form");
    if (!form) return;
    const next = visibility(formId, additions, new FormData(form));
    setShown((now) => (now.size === next.size && [...next].every((part) => now.has(part)) ? now : next));
  };
  useEffect(update);
  useEffect(() => {
    const form = marker.current?.closest("form");
    if (!form) return;
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    return () => {
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
    };
  }, [marker, formId, additions]);
  return shown;
}

function Section({ section, shown, heading }: { section: AddedSection; shown: boolean; heading: "h2" | "legend" }) {
  const { cards } = useContext(AddedContext);
  const body = (
    <>
      {section.intro && <p className="max-w-[68ch] whitespace-pre-line"><LinkedText text={section.intro} /></p>}
      {section.questions.map((question) => (
        <Question key={question.id} question={question} />
      ))}
    </>
  );
  // The session form puts each section in a box with its heading as the legend; the others
  // head each section and box each question.
  if (heading === "legend") {
    return (
      <fieldset disabled={!shown} hidden={!shown} className={shown ? "grid gap-5 rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f" : undefined}>
        <legend className={`${boxLegend} text-lg`}>{section.heading}</legend>
        {body}
      </fieldset>
    );
  }
  return (
    <fieldset disabled={!shown} hidden={!shown} className={shown ? `grid min-w-0 ${cards ? "gap-6" : "gap-5"}` : undefined}>
      <legend className="sr-only">{section.heading}</legend>
      <h2 aria-hidden className="mt-2 text-xl font-semibold">{section.heading}</h2>
      {body}
    </fieldset>
  );
}

const star = <span aria-hidden="true" className="text-[#B3261E] dark:text-[#F2B8B5]"> *</span>;
const errorText = "block text-sm font-semibold text-[#B3261E] dark:text-[#F2B8B5]";

function Question({ question }: { question: AddedQuestion }) {
  const { saved, errors, cards, admins } = useContext(AddedContext);
  const box = cards ? `${card} grid gap-2` : "grid gap-2";
  if (question.kind === "text") return <p className="max-w-[68ch] whitespace-pre-line"><LinkedText text={question.label} /></p>;

  const name = addedField(question.id);
  const id = `added-${question.id}`;
  const value = saved.find((answer) => answer.id === question.id)?.value ?? [];
  const error = errors[name];
  const describedBy = [question.help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const required = question.required && <>{star}<span className="sr-only"> (required)</span></>;
  const help = question.help && <span id={`${id}-help`} className="block text-sm whitespace-pre-line opacity-80"><LinkedText text={question.help} /></span>;
  const problem = error && <span id={`${id}-error`} className={errorText}>{error}</span>;

  if (question.kind === "one" || question.kind === "many") {
    return (
      <fieldset className={cards ? card : undefined} aria-describedby={describedBy}>
        <legend className="float-left w-full font-medium whitespace-pre-line">{question.label}{required}</legend>
        <div className="clear-left grid gap-2 pt-2">
          {help}
          {question.options.map((option) => (
            <label key={option.key} className="flex items-start gap-3">
              <input
                type={question.kind === "many" ? "checkbox" : "radio"}
                name={name}
                value={option.key}
                defaultChecked={value.includes(option.key)}
                className="mt-1 size-4 shrink-0"
              />
              <span>{option.label}</span>
            </label>
          ))}
          {problem}
        </div>
      </fieldset>
    );
  }

  if (question.kind === "admins") {
    return (
      <div className={box}>
        <label htmlFor={id} className="block font-medium whitespace-pre-line">{question.label}{required}</label>
        {help}
        <AdminTagField id={id} name={name} admins={admins} initial={value} describedBy={describedBy} invalid={Boolean(error)} />
        {problem}
      </div>
    );
  }

  const field = { id, name, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy };
  return (
    <div className={box}>
      <label htmlFor={id} className="block font-medium whitespace-pre-line">{question.label}{required}</label>
      {help}
      {question.kind === "dropdown" ? (
        <select {...field} defaultValue={value[0] ?? ""} className={`${inputClass} max-w-md`}>
          <option value="">Choose…</option>
          {question.options.map((option) => (
            <option key={option.key} value={option.key}>{option.label}</option>
          ))}
        </select>
      ) : question.kind === "long" ? (
        <textarea {...field} rows={4} maxLength={ADDED_LIMITS.long} defaultValue={value[0] ?? ""} className={inputClass} />
      ) : (
        <input {...field} type="text" maxLength={ADDED_LIMITS.short} defaultValue={value[0] ?? ""} className={inputClass} />
      )}
      {problem}
    </div>
  );
}
