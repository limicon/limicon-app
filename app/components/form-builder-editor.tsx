import { card, dangerButton, FieldError, inputClass, secondaryButton } from "~/components/admin-ui";
import { EditorRow, MemberView, OptionMarker, QuestionBox, ResponsePreview } from "~/components/form-question-box";
import {
  ADDED_KINDS,
  CUSTOM,
  kindsFor,
  ADDED_LIMITS,
  conditionSources,
  hasChoices,
  newId,
  type AddedKind,
  type AddedQuestion,
  type AddedSection,
} from "~/lib/form-builder";

/**
 * The parts of the console's form editors for questions and sections admins add
 * (app/lib/form-builder.ts): used by Edit on a built-in form and on one made from scratch.
 */

type Kinds = readonly (typeof ADDED_KINDS)[number][];
const DEFAULT_KINDS = kindsFor(CUSTOM);

export const blankQuestion = (kind: AddedKind): AddedQuestion => ({
  id: newId(),
  kind,
  label: "",
  help: "",
  required: false,
  options: hasChoices(kind) ? [{ key: newId(), label: "" }] : [],
});

export const blankSection = (): AddedSection => ({ id: newId(), heading: "", intro: "", showIf: null, questions: [] });

export function moved<T>(list: T[], index: number, by: -1 | 1): T[] {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + by, 0, item!);
  return next;
}

/** Added questions in order, each in its own box, with a button to add another. */
export function QuestionList({
  questions,
  errors,
  onChange,
  kinds = DEFAULT_KINDS,
}: {
  questions: AddedQuestion[];
  errors: Record<string, string>;
  onChange: (questions: AddedQuestion[]) => void;
  /** The kinds this form offers (app/lib/form-builder.ts → `kindsFor`). */
  kinds?: Kinds;
}) {
  return (
    <div className="grid gap-4">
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
          kinds={kinds}
        />
      ))}
      <div>
        <button type="button" onClick={() => onChange([...questions, blankQuestion("short")])} className={secondaryButton}>
          + Add a question here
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
  kinds,
}: {
  question: AddedQuestion;
  errors: Record<string, string>;
  first: boolean;
  last: boolean;
  onChange: (change: Partial<AddedQuestion>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  kinds: Kinds;
}) {
  const id = (part: string) => `q-${question.id}-${part}`;
  const err = (part: string) => errors[`${question.id}.${part}`];
  const invalid = (part: string) => (err(part) ? { "aria-invalid": true, "aria-describedby": `${id(part)}-error` } : {});
  const choices = hasChoices(question.kind);
  const isText = question.kind === "text";
  const name = question.label || (isText ? "Untitled text" : "Untitled question");
  const hasError = Object.keys(errors).some(
    (key) => key.startsWith(`${question.id}.`) || question.options.some((o) => key === `${o.key}.label`),
  );
  const setKind = (kind: AddedKind) =>
    onChange({
      kind,
      required: kind === "text" ? false : question.required,
      options: hasChoices(kind) ? (question.options.length ? question.options : [{ key: newId(), label: "" }]) : [],
    });
  const setOption = (key: string, label: string) => onChange({ options: question.options.map((o) => (o.key === key ? { ...o, label } : o)) });
  const addOption = () => {
    const key = newId();
    onChange({ options: [...question.options, { key, label: "" }] });
    requestAnimationFrame(() => document.getElementById(`o-${key}`)?.focus());
  };

  return (
    <QuestionBox
      name={name}
      editLabel={isText ? "Edit text" : "Edit question"}
      startEditing={!question.label}
      forceEditing={hasError}
      view={
        <MemberView
          label={question.label}
          hints={isText ? [] : [question.help]}
          format={question.kind}
          choices={question.options.map((o) => o.label)}
          required={question.required}
        />
      }
      tools={
        <>
          <div className="flex gap-1">
            <button type="button" onClick={() => onMove(-1)} disabled={first} aria-label={`Move “${name}” up`} className={`${secondaryButton} flex-1 disabled:opacity-40`}>↑</button>
            <button type="button" onClick={() => onMove(1)} disabled={last} aria-label={`Move “${name}” down`} className={`${secondaryButton} flex-1 disabled:opacity-40`}>↓</button>
          </div>
          <button
            type="button"
            onClick={() => confirm(`Delete the question “${name}”? Answers already given keep it.`) && onRemove()}
            aria-label={`Delete the question “${name}”`}
            className={dangerButton}
          >
            Delete question
          </button>
        </>
      }
      edit={
        <div className="grid gap-4">
          <EditorRow label={isText ? "Text" : "Question"} htmlFor={id("label")}>
            <textarea
              id={id("label")}
              rows={isText ? 3 : 1}
              maxLength={ADDED_LIMITS.label}
              value={question.label}
              placeholder={isText ? "The text members read" : "Question"}
              onChange={(event) => onChange({ label: event.target.value })}
              className={inputClass}
              {...invalid("label")}
            />
            <FieldError id={`${id("label")}-error`} message={err("label")} />
          </EditorRow>
          {!isText && (
            <EditorRow label="Hint" htmlFor={id("help")}>
              <input
                id={id("help")}
                maxLength={ADDED_LIMITS.help}
                value={question.help}
                placeholder="Optional: a line under the question"
                onChange={(event) => onChange({ help: event.target.value })}
                className={inputClass}
                {...invalid("help")}
              />
              <FieldError id={`${id("help")}-error`} message={err("help")} />
            </EditorRow>
          )}
          <EditorRow label="Format" htmlFor={id("kind")}>
            <select id={id("kind")} value={question.kind} onChange={(event) => setKind(event.target.value as AddedKind)} className={`${inputClass} max-w-xs`}>
              {kinds.map((k) => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
          </EditorRow>
          {!isText && (
            <EditorRow label="Response">
              {choices ? (
                <div className="grid gap-2">
                  {question.options.map((option, index) => {
                    const optionId = `o-${option.key}`;
                    const optionError = errors[`${option.key}.label`];
                    return (
                      <div key={option.key}>
                        <div className="flex items-center gap-2">
                          <OptionMarker format={question.kind} index={index} />
                          <input
                            id={optionId}
                            aria-label={`Option ${index + 1}`}
                            placeholder={`Option ${index + 1}`}
                            maxLength={ADDED_LIMITS.option}
                            value={option.label}
                            onChange={(event) => setOption(option.key, event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                if (question.options.length < ADDED_LIMITS.options) addOption();
                              }
                            }}
                            className={`${inputClass} flex-1`}
                            {...(optionError ? { "aria-invalid": true, "aria-describedby": `${optionId}-error` } : {})}
                          />
                          <button
                            type="button"
                            onClick={() => onChange({ options: moved(question.options, index, -1) })}
                            disabled={index === 0}
                            aria-label={`Move option ${index + 1} up`}
                            className={`${secondaryButton} disabled:opacity-40`}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => onChange({ options: question.options.filter((o) => o.key !== option.key) })}
                            aria-label={`Remove option ${index + 1}`}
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
                  {question.options.length < ADDED_LIMITS.options && (
                    <button type="button" onClick={addOption} className="flex w-fit items-center gap-2 text-sm font-semibold underline">
                      <OptionMarker format={question.kind} index={question.options.length} />
                      Add another option
                    </button>
                  )}
                </div>
              ) : (
                <ResponsePreview format={question.kind} />
              )}
            </EditorRow>
          )}
          {!isText && (
            <div className="border-t border-brand-e2e8e9 pt-3 dark:border-brand-24363b">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={question.required} onChange={(event) => onChange({ required: event.target.checked })} className="size-4" />
                Required field
              </label>
            </div>
          )}
        </div>
      }
    />
  );
}

/** An added section: its heading and text, when it shows, and its questions. */
export function SectionEditor({
  section,
  sources,
  errors,
  first,
  last,
  onChange,
  onMove,
  onRemove,
  kinds = DEFAULT_KINDS,
}: {
  section: AddedSection;
  sources: ReturnType<typeof conditionSources>;
  errors: Record<string, string>;
  first: boolean;
  last: boolean;
  onChange: (change: Partial<AddedSection>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  kinds?: Kinds;
}) {
  const id = (part: string) => `s-${section.id}-${part}`;
  const err = (part: string) => errors[`${section.id}.${part}`];
  const invalid = (part: string) => (err(part) ? { "aria-invalid": true, "aria-describedby": `${id(part)}-error` } : {});
  const source = section.showIf ? sources.find((s) => s.field === section.showIf!.field) : undefined;
  const name = section.heading || "Untitled section";

  return (
    <section className={`${card} grid gap-5 border-2 border-dashed border-brand-8cc7d3`} aria-label={`Added section: ${name}`}>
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
      <fieldset className="grid gap-2 rounded-lg bg-brand-f4f7f7 p-4 dark:bg-brand-0f1c1e" aria-describedby={err("showIf") ? `${id("showIf")}-error` : undefined}>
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
        questions={section.questions}
        errors={errors}
        onChange={(questions) => onChange({ questions })}
        kinds={kinds}
      />
    </section>
  );
}

