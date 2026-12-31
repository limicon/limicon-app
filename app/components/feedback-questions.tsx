import { useState } from "react";

import { AddedFormProvider, AddedQuestions, AddedSections, useHeadingShown, useRequired, useShown } from "~/components/added-questions";
import { card, inputClass, secondaryButton } from "~/components/admin-ui";
import { VoiceNoteField } from "~/components/voice-note-field";
import { EXPERIENCE_OPTIONS, TENSION_OPTIONS, type Harvest, type HostDraft } from "~/lib/feedback";
import type { AddedAnswer, FormAdditions } from "~/lib/form-builder";
import { relabel, type Wording } from "~/lib/form-wording";

/**
 * The Host Feedback and Session Participant Feedback questions, in the wording admins set (app/lib/form-wording.ts),
 * without the optional ones they hid, and with the questions and sections they added
 * (app/lib/form-builder.ts).
 * The members' form shows them, and so does the console's preview, where `preview` swaps the
 * voice note recorder for a picture of it, so nothing is uploaded.
 */

const question = "block font-medium";
const help = "block text-sm opacity-80";
const errorText = "mt-1 block text-sm font-semibold text-[#B3261E] dark:text-[#F2B8B5]";
export const required = <span aria-hidden className="text-[#B3261E] dark:text-[#F2B8B5]"> *</span>;

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <span id={id} className={errorText}>{message}</span> : null;
}

type Props<Saved> = {
  wording: Wording;
  additions: FormAdditions;
  saved: (Saved & { added?: AddedAnswer[] }) | null;
  errors: Record<string, string>;
  onBusy: (busy: boolean) => void;
  preview?: boolean;
};

function VoiceNote({ wording, saved, errors, onBusy, preview }: Props<{ voiceNoteKey: string | null }>) {
  const shown = useShown();
  const req = useRequired();
  if (!shown("voiceNote")) return null;
  if (preview) {
    return (
      <div className={`${card} grid gap-2`}>
        <span className={question}>{wording.voiceNote}{req("voiceNote") && required}</span>
        <span className={help}>{wording.voiceNoteHelp}</span>
        <span>
          <button type="button" disabled className={`${secondaryButton} opacity-60`}>● Record</button>
        </span>
      </div>
    );
  }
  return (
    <VoiceNoteField
      name="voiceNote"
      label={<>{wording.voiceNote}{req("voiceNote") && required}</>}
      help={wording.voiceNoteHelp!}
      initialKey={saved?.voiceNoteKey ?? null}
      error={errors.voiceNote}
      onBusy={onBusy}
    />
  );
}

function CheckboxGroup({
  name,
  legend,
  helpText,
  options,
  checked,
  other,
  error,
}: {
  name: string;
  legend: string;
  helpText?: string;
  options: readonly { key: string; label: string }[];
  checked: string[];
  other: string | null;
  error?: string;
}) {
  const [otherOn, setOtherOn] = useState(other !== null);
  return (
    <fieldset className={card} aria-describedby={error ? `${name}-error` : undefined}>
      <legend className={`${question} float-left w-full`}>{legend}{required}</legend>
      <div className="clear-left grid gap-2 pt-2">
      <span className={help}>{helpText ?? "Check all that apply."}</span>
      {options.map((option) => (
        <label key={option.key} className="flex items-start gap-3">
          <input type="checkbox" name={name} value={option.key} defaultChecked={checked.includes(option.key)} className="mt-1 size-4" />
          <span>{option.label}</span>
        </label>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-3">
          <input type="checkbox" name={`${name}OtherOn`} checked={otherOn} onChange={(event) => setOtherOn(event.target.checked)} className="size-4" />
          <span>Other:</span>
        </label>
        <input
          type="text"
          name={`${name}Other`}
          aria-label={`${legend} Other`}
          defaultValue={other ?? ""}
          maxLength={500}
          onInput={(event) => setOtherOn(event.currentTarget.value.trim() !== "")}
          className={`${inputClass} max-w-sm flex-1`}
        />
      </div>
      <FieldError id={`${name}-error`} message={error} />
      </div>
    </fieldset>
  );
}

function RadioGroup({
  name,
  legend,
  helpText,
  options,
  value,
  onChange,
  error,
}: {
  name: string;
  legend: string;
  helpText?: string;
  options: { value: string; label: string }[];
  value: string | null;
  onChange?: (value: string) => void;
  error?: string;
}) {
  return (
    <fieldset className={card} aria-describedby={error ? `${name}-error` : undefined}>
      <legend className={`${question} float-left w-full`}>{legend}{required}</legend>
      <div className="clear-left grid gap-2 pt-2">
      {helpText && <span className={help}>{helpText}</span>}
      {options.map((option) => (
        <label key={option.value} className="flex items-start gap-3">
          <input
            type="radio"
            name={name}
            value={option.value}
            defaultChecked={value === option.value}
            onChange={() => onChange?.(option.value)}
            className="mt-1 size-4"
          />
          <span>{option.label}</span>
        </label>
      ))}
      <FieldError id={`${name}-error`} message={error} />
      </div>
    </fieldset>
  );
}

function LongAnswer({ name, label, value, max = 10000, error }: { name: string; label: string; value: string | null; max?: number; error?: string }) {
  const req = useRequired();
  return (
    <label className={`${card} grid gap-2`}>
      <span className={question}>{label}{req(name) && required}</span>
      <textarea
        name={name}
        defaultValue={value ?? ""}
        rows={4}
        maxLength={max}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        className={inputClass}
      />
      <FieldError id={`${name}-error`} message={error} />
    </label>
  );
}

export function HostQuestions(props: Props<HostDraft>) {
  const { saved, errors, additions } = props;
  const hadTensions = saved?.hadTensions == null ? null : saved.hadTensions ? "yes" : "no";
  const initial = { experience: saved?.experience, hadTensions, tensions: saved?.tensions, wantsSupport: saved?.wantsSupport == null ? null : saved.wantsSupport ? "yes" : "no" };
  return (
    <AddedFormProvider formId="host-feedback" additions={additions} saved={saved?.added} errors={errors} initial={initial}>
      <HostBody {...props} />
    </AddedFormProvider>
  );
}

function HostBody(props: Props<HostDraft>) {
  const { wording: w, saved, errors } = props;
  const shown = useShown();
  const req = useRequired();
  const heading = useHeadingShown();
  const [hadTensions, setHadTensions] = useState<string | null>(saved?.hadTensions == null ? null : saved.hadTensions ? "yes" : "no");
  return (
    <>
      <VoiceNote {...props} />
      {shown("participantCount") && (
      <label className={`${card} grid gap-2`}>
        <span className={question}>{w.participantCount}{req("participantCount") && required}</span>
        <input
          type="number"
          name="participantCount"
          min={0}
          step={1}
          inputMode="numeric"
          defaultValue={saved?.participantCount ?? ""}
          aria-invalid={errors.participantCount ? true : undefined}
          aria-describedby={errors.participantCount ? "participantCount-error" : undefined}
          className={`${inputClass} max-w-[10rem]`}
        />
        <FieldError id="participantCount-error" message={errors.participantCount} />
      </label>
      )}

      {heading("feedback") && <h2 className="text-xl font-semibold">Feedback</h2>}
      <CheckboxGroup
        name="experience"
        legend={w.experience!}
        options={relabel(EXPERIENCE_OPTIONS, w, "experience")}
        checked={saved?.experience ?? []}
        other={saved?.experienceOther ?? null}
        error={errors.experience}
      />
      {shown("howItWent") && <LongAnswer name="howItWent" label={w.howItWent!} value={saved?.howItWent ?? null} error={errors.howItWent} />}
      {shown("organizerFeedback") && <LongAnswer name="organizerFeedback" label={w.organizerFeedback!} value={saved?.organizerFeedback ?? null} error={errors.organizerFeedback} />}
      <RadioGroup
        name="hadTensions"
        legend={w.hadTensions!}
        helpText={w.hadTensionsHelp}
        options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]}
        value={hadTensions}
        onChange={setHadTensions}
        error={errors.hadTensions}
      />
      <AddedQuestions slot="feedback" />
      <AddedSections slot="feedback" />

      {hadTensions === "yes" && (
        <>
          {heading("tension") && <h2 className="text-xl font-semibold">Tension</h2>}
          <CheckboxGroup
            name="tensions"
            legend={w.tensions!}
            options={relabel(TENSION_OPTIONS, w, "tensions")}
            checked={saved?.tensions ?? []}
            other={saved?.tensionsOther ?? null}
            error={errors.tensions}
          />
          {shown("tensionsDescription") && <LongAnswer name="tensionsDescription" label={w.tensionsDescription!} value={saved?.tensionsDescription ?? null} error={errors.tensionsDescription} />}
          <RadioGroup
            name="wantsSupport"
            legend={w.wantsSupport!}
            options={[{ value: "yes", label: w.supportYes! }, { value: "no", label: w.supportNo! }]}
            value={saved?.wantsSupport == null ? null : saved.wantsSupport ? "yes" : "no"}
            error={errors.wantsSupport}
          />
          <AddedQuestions slot="tension" />
        </>
      )}
      <AddedSections slot="tension" />
    </>
  );
}

export function HarvestQuestions(props: Props<Harvest>) {
  return (
    <AddedFormProvider formId="harvest" additions={props.additions} saved={props.saved?.added} errors={props.errors}>
      <HarvestBody {...props} />
    </AddedFormProvider>
  );
}

function HarvestBody(props: Props<Harvest>) {
  const { wording: w, saved, errors } = props;
  const shown = useShown();
  const req = useRequired();
  const heading = useHeadingShown();
  return (
    <>
      <VoiceNote {...props} />

      {heading("harvest") && <h2 className="text-xl font-semibold">Harvest</h2>}
      {shown("takeaway") && <LongAnswer name="takeaway" label={w.takeaway!} value={saved?.takeaway ?? null} error={errors.takeaway} />}
      {shown("feedBack") && <LongAnswer name="feedBack" label={w.feedBack!} value={saved?.feedBack ?? null} error={errors.feedBack} />}
      {shown("attractedRepelled") && <LongAnswer name="attractedRepelled" label={w.attractedRepelled!} value={saved?.attractedRepelled ?? null} error={errors.attractedRepelled} />}
      {shown("oneWord") && (
        <label className={`${card} grid gap-2`}>
          <span className={question}>{w.oneWord}{req("oneWord") && required}</span>
          <input
            type="text"
            name="oneWord"
            defaultValue={saved?.oneWord ?? ""}
            maxLength={60}
            aria-invalid={errors.oneWord ? true : undefined}
            aria-describedby={errors.oneWord ? "oneWord-error" : undefined}
            className={`${inputClass} max-w-sm`}
          />
          <FieldError id="oneWord-error" message={errors.oneWord} />
        </label>
      )}
      <AddedQuestions slot="harvest" />
      <AddedSections slot="harvest" />
    </>
  );
}
