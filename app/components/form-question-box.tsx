import { useState } from "react";

import { FieldError, inputClass, secondaryButton } from "~/components/admin-ui";
import { choosesFrom, FORMAT_LABELS, type QuestionBlock, type ResponseFormat } from "~/lib/form-blocks";
import { WORDING_MAX, type WordingItem } from "~/lib/form-wording";

/**
 * The console's form editors show each question in a box of its own, the way members see it, with
 * Edit question beside it. Editing turns the box into Question, Format and Response, whether the
 * question came with the app or an admin added it.
 */

export const boxClass =
  "rounded-xl border-2 border-brand-c9dadc bg-white p-4 shadow-sm dark:border-brand-3a5359 dark:bg-brand-0f1c1e";

const star = (
  <span aria-hidden className="ml-1 text-[#B3261E] dark:text-[#F2B8B5]">
    *
  </span>
);

export function Badge({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "changed" }) {
  const colors = tone === "changed" ? "bg-[#F9DCBD] text-[#5A3612]" : "bg-brand-e2e8e9 text-brand-24363b";
  return <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${colors}`}>{children}</span>;
}

/** A box that shows `view`, or `edit` while editing, with Edit question (or Done) and `tools` beside it. */
export function QuestionBox({
  view,
  edit,
  tools,
  startEditing = false,
  forceEditing = false,
  editLabel = "Edit question",
  name,
  dimmed = false,
}: {
  view: React.ReactNode;
  edit: React.ReactNode;
  tools?: React.ReactNode;
  startEditing?: boolean;
  /** Kept open while something in it needs fixing. */
  forceEditing?: boolean;
  editLabel?: string;
  /** What the box holds, for the button's accessible name. */
  name: string;
  dimmed?: boolean;
}) {
  const [editing, setEditing] = useState(startEditing);
  const open = editing || forceEditing;
  return (
    <div className={`${boxClass} ${open ? "ring-2 ring-brand-8cc7d3" : ""}`}>
      <div className="flex flex-wrap gap-4 sm:flex-nowrap">
        <div className={`min-w-0 flex-1 basis-64 ${!open && dimmed ? "opacity-75" : ""}`}>{open ? edit : view}</div>
        <div className="flex flex-wrap items-start gap-1 sm:w-36 sm:shrink-0 sm:flex-col sm:items-stretch">
          <button
            type="button"
            onClick={() => setEditing(!open)}
            disabled={forceEditing}
            aria-expanded={open}
            aria-label={open ? `Done editing “${name}”` : `${editLabel}: “${name}”`}
            className={`${secondaryButton} disabled:opacity-40`}
          >
            {open ? "Done" : editLabel}
          </button>
          {tools}
        </div>
      </div>
    </div>
  );
}

/** A question as members see it: the question, its hints and how they answer, not usable here. */
export function MemberView({
  label,
  hints = [],
  format,
  choices = [],
  required,
  badges,
}: {
  label: string;
  hints?: string[];
  format: ResponseFormat;
  choices?: string[];
  required: boolean;
  badges?: React.ReactNode;
}) {
  if (format === "text") {
    return (
      <div>
        <p className="max-w-[68ch] whitespace-pre-line">{label || <em className="opacity-70">No text yet</em>}</p>
        {badges && <p className="mt-1">{badges}</p>}
      </div>
    );
  }
  if (format === "checkbox") {
    return (
      <div>
        <label className="flex items-start gap-2">
          <input type="checkbox" disabled className="mt-1 size-4" />
          <span className="font-medium">
            {label}
            {required && star}
            {badges}
          </span>
        </label>
        {hints.map((hint, i) => (
          <p key={i} className="mt-1 pl-6 text-sm opacity-80 whitespace-pre-line">{hint}</p>
        ))}
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <p className="font-medium">
        {label || <em className="font-normal opacity-70">Untitled question</em>}
        {required && star}
        {badges}
      </p>
      {hints.filter(Boolean).map((hint, i) => (
        <p key={i} className="-mt-1 text-sm opacity-80 whitespace-pre-line">{hint}</p>
      ))}
      <ResponsePreview format={format} choices={choices} />
    </div>
  );
}

/** How members answer, drawn in the chosen format but not usable here. */
export function ResponsePreview({ format, choices = [] }: { format: ResponseFormat; choices?: string[] }) {
  const field = `${inputClass} max-w-xl opacity-80`;
  if (choosesFrom(format)) {
    if (choices.length === 0) return <p className="text-sm italic opacity-70">No options yet.</p>;
    if (format === "dropdown") {
      return (
        <select disabled aria-label="Dropdown, as members see it" className={field}>
          <option>Choose…</option>
          {choices.map((choice, i) => (
            <option key={i}>{choice}</option>
          ))}
        </select>
      );
    }
    return (
      <div className="grid gap-1">
        {choices.map((choice, i) => (
          <label key={i} className="flex items-start gap-2">
            <input type={format === "many" ? "checkbox" : "radio"} disabled className="mt-1 size-4" />
            <span>{choice || <em className="opacity-70">Option {i + 1}</em>}</span>
          </label>
        ))}
      </div>
    );
  }
  switch (format) {
    case "long":
      return <textarea disabled rows={3} aria-label="Paragraph answer, as members see it" placeholder="Their answer" className={field} />;
    case "names":
      return <textarea disabled rows={2} aria-label="Names, as members see it" placeholder="Names, or type @ to tag a member" className={field} />;
    case "admins":
      return <input disabled aria-label="Tag admins, as members see it" placeholder="Start typing an admin's name" className={field} />;
    case "people":
      return <input disabled aria-label="Members, as members see it" placeholder="Start typing a member's name" className={field} />;
    case "date":
    case "time":
    case "number":
      return <input disabled type={format} aria-label={`${FORMAT_LABELS[format]}, as members see it`} className={`${field} max-w-[14rem]`} />;
    case "phone":
      return <input disabled type="tel" aria-label="Phone number, as members see it" placeholder="Phone number" className={`${field} max-w-[14rem]`} />;
    case "photo":
    case "files":
    case "voice":
      return (
        <span className={`${secondaryButton} inline-block w-fit opacity-70`}>
          {format === "photo" ? "Choose a photo" : format === "files" ? "Choose files" : "● Record a voice note"}
        </span>
      );
    default:
      return <input disabled aria-label="Short answer, as members see it" placeholder="Their answer" className={field} />;
  }
}

/** One piece of a built-in form's wording, with the original a click away when it's changed. */
export function WordingInput({
  item,
  label,
  value,
  error,
  onChange,
  placeholder,
  marker,
}: {
  item: WordingItem;
  label?: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** A radio, checkbox or number in front, for a choice. */
  marker?: React.ReactNode;
}) {
  const id = `wording-${item.key.replaceAll(".", "-")}`;
  const changed = value.trim() !== item.text;
  const invalid = error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};
  const props = {
    id,
    maxLength: WORDING_MAX,
    value,
    placeholder,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
    className: `${inputClass} ${marker ? "flex-1" : "mt-1"}`,
    ...invalid,
  };
  const box = item.long ? <textarea rows={Math.min(6, Math.max(2, Math.ceil(value.length / 90)))} {...props} /> : <input {...props} />;
  return (
    <div>
      {label && (
        <label htmlFor={id} className="block text-sm font-medium">
          {label}
          {changed && <Badge tone="changed">Changed</Badge>}
        </label>
      )}
      {marker ? (
        <div className="flex items-center gap-2">
          {marker}
          {box}
          {!label && changed && <Badge tone="changed">Changed</Badge>}
        </div>
      ) : (
        box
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

/** The mark in front of an option while editing it, as members see it. */
export function OptionMarker({ format, index }: { format: ResponseFormat; index: number }) {
  return (
    <span aria-hidden className="w-6 shrink-0 text-center opacity-60">
      {format === "many" ? "☐" : format === "one" ? "○" : `${index + 1}.`}
    </span>
  );
}

/** A labeled row in the editor: Question, Format, Response. */
export function EditorRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[7rem_1fr] sm:items-start sm:gap-3">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="pt-2 text-sm font-semibold">{label}:</label>
      ) : (
        <p className="pt-2 text-sm font-semibold">{label}:</p>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A built-in question: reworded here, its format fixed because the app uses the answer. */
export function BuiltInQuestionBox({
  block,
  values,
  errors,
  onChange,
  required,
  onRequired,
  hidden,
  onHide,
  onDelete,
}: {
  block: QuestionBlock;
  values: Record<string, string | undefined>;
  errors: Record<string, string>;
  onChange: (key: string, value: string) => void;
  required: boolean;
  /** For a question where admins choose whether it needs an answer. */
  onRequired?: (needed: boolean) => void;
  hidden: boolean;
  onHide?: (hide: boolean) => void;
  onDelete?: () => void;
}) {
  const text = (item: WordingItem) => values[item.key] ?? item.text;
  const items = [block.question, ...block.hints, ...block.choices];
  const changed = items.some((item) => text(item).trim() !== item.text);
  const hasError = items.some((item) => errors[item.key]);
  const label = text(block.question);
  const formatId = `format-${block.question.key.replaceAll(".", "-")}`;
  const badges = (
    <>
      {changed && <Badge tone="changed">Changed</Badge>}
      {hidden && <Badge>Hidden</Badge>}
    </>
  );

  return (
    <QuestionBox
      name={label}
      dimmed={hidden}
      forceEditing={hasError}
      view={<MemberView label={label} hints={block.hints.map(text)} format={block.format} choices={block.choices.map(text)} required={required} badges={badges} />}
      tools={
        onDelete && (
          <button
            type="button"
            onClick={() =>
              confirm(
                `Delete the question “${label.trim() || block.question.text}”? Its hints and choices go with it. Members stop seeing it once you save the form. Reports already sent keep their answers to it.`,
              ) && onDelete()
            }
            aria-label={`Delete the question “${label.trim() || block.question.text}”`}
            className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[#B3261E] hover:bg-[#B3261E]/10 dark:text-[#F2B8B5]"
          >
            Delete question
          </button>
        )
      }
      edit={
        <div className="grid gap-4">
          <EditorRow label="Question" htmlFor={`wording-${block.question.key.replaceAll(".", "-")}`}>
            <WordingInput item={block.question} value={label} error={errors[block.question.key]} onChange={(v) => onChange(block.question.key, v)} />
          </EditorRow>
          {block.hints.map((hint) => (
            <EditorRow key={hint.key} label="Hint" htmlFor={`wording-${hint.key.replaceAll(".", "-")}`}>
              <WordingInput item={hint} value={text(hint)} error={errors[hint.key]} onChange={(v) => onChange(hint.key, v)} />
            </EditorRow>
          ))}
          <EditorRow label="Format" htmlFor={formatId}>
            <select id={formatId} disabled value={block.format} className={`${inputClass} max-w-xs`} aria-describedby={`${formatId}-note`}>
              <option value={block.format}>{FORMAT_LABELS[block.format]}</option>
            </select>
            <p id={`${formatId}-note`} className="mt-1 text-sm opacity-80">This question came with the app, which uses its answers, so its format stays.</p>
          </EditorRow>
          <EditorRow label="Response">
            {block.choices.length > 0 ? (
              <div className="grid gap-2">
                {block.choices.map((choice, index) => (
                  <WordingInput
                    key={choice.key}
                    item={choice}
                    value={text(choice)}
                    error={errors[choice.key]}
                    onChange={(v) => onChange(choice.key, v)}
                    placeholder={`Option ${index + 1}`}
                    marker={<OptionMarker format={block.format} index={index} />}
                  />
                ))}
                <p className="text-sm opacity-80">
                  You can reword these options. {block.shared ? "Another question shows the same options, so rewording one here rewords it there too." : ""}
                </p>
              </div>
            ) : (
              <ResponsePreview format={block.format} />
            )}
          </EditorRow>
          {(onRequired || onHide) && (
            <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-brand-e2e8e9 pt-3 dark:border-brand-24363b">
              {onRequired && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={required} onChange={(event) => onRequired(event.target.checked)} className="size-4" />
                  Required field
                </label>
              )}
              {onHide && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={hidden} onChange={(event) => onHide(event.target.checked)} className="size-4" />
                  Hide from members
                </label>
              )}
            </div>
          )}
        </div>
      }
    />
  );
}

/** A built-in piece of text with no answer, such as the introduction. */
export function BuiltInTextBox({
  item,
  value,
  error,
  hidden,
  onChange,
}: {
  item: WordingItem;
  value: string;
  error?: string;
  hidden: boolean;
  onChange: (value: string) => void;
}) {
  const changed = value.trim() !== item.text;
  const heading = item.label === "Section heading";
  return (
    <QuestionBox
      name={item.label}
      editLabel="Edit text"
      dimmed={hidden}
      forceEditing={Boolean(error)}
      view={
        <div>
          <p className="text-xs font-semibold tracking-wide uppercase opacity-70">
            {item.label}
            {changed && <Badge tone="changed">Changed</Badge>}
            {hidden && <Badge>Hidden</Badge>}
          </p>
          <p className={`mt-1 max-w-[68ch] whitespace-pre-line ${heading ? "text-lg font-semibold" : ""}`}>{value}</p>
        </div>
      }
      edit={
        <EditorRow label={item.label} htmlFor={`wording-${item.key.replaceAll(".", "-")}`}>
          <WordingInput item={item} value={value} error={error} onChange={onChange} />
        </EditorRow>
      }
    />
  );
}
