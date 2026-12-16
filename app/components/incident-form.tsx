import { useEffect, useRef, useState } from "react";
import { Form, useNavigation } from "react-router";

import { AddedFormProvider, AddedQuestions, AddedSections, useShown } from "~/components/added-questions";
import { card, inputClass, primaryButton } from "~/components/admin-ui";
import { MentionTextarea } from "~/components/mention-textarea";
import { RichText } from "~/components/rich-text";
import { CodeOfConduct } from "~/content/policies";
import type { FormAdditions } from "~/lib/form-builder";
import { relabel, type Wording } from "~/lib/form-wording";
import {
  AFFECTED_OPTIONS,
  CONTACT_OPTIONS,
  LONG_MAX,
  OTHERS_ROLE_OPTIONS,
  PLACE_OPTIONS,
  PREFERENCE_OPTIONS,
  ROLE_OPTIONS,
  rolesAt,
  SHORT_MAX,
  STOP_OPTIONS,
  TYPE_OPTIONS,
  YES_NO_OPTIONS,
  type Option,
} from "~/lib/incidents";
import type { RichDoc } from "~/lib/rich-text";

/**
 * The Incident Report form, in the wording admins set (app/lib/form-wording.ts), with the questions
 * and sections they added and without the questions they deleted (app/lib/form-builder.ts).
 * The members' page shows it, and so does the console's preview, where `preview` keeps it from
 * sending.
 */

const errorText = "block text-sm font-semibold text-[#B3261E] dark:text-[#F2B8B5]";
const star = <span aria-hidden="true" className="text-[#B3261E] dark:text-[#F2B8B5]"> *</span>;
const TEAM_EMAIL ="team@limicon.org";
const teamLink = <a href={`mailto:${TEAM_EMAIL}`} className="underline">{TEAM_EMAIL}</a>;

type Errors = Record<string, string>;

export type IncidentFormProps = {
  wording: Wording;
  additions: FormAdditions;
  conduct: RichDoc | null;
  conductUpdated: string | null;
  email: string | null;
  zone: string;
  today: string;
  errors: Errors;
  preview?: boolean;
};

export function IncidentForm(props: IncidentFormProps) {
  return (
    <AddedFormProvider formId="incident" additions={props.additions} errors={props.errors}>
      <IncidentBody {...props} />
    </AddedFormProvider>
  );
}

function IncidentBody({ wording: w, additions, conduct, conductUpdated, email, zone, today, errors, preview = false }: IncidentFormProps) {
  const shown = useShown();
  // A section's heading goes once admins deleted all its questions and added none.
  const hasQuestions = (slot: string, keys: string[]) => keys.some(shown) || (additions.slots[slot]?.questions.length ?? 0) > 0;
  const busy = useNavigation().state !== "idle";
  const [contactBy, setContactBy] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const problems = useRef<HTMLParagraphElement>(null);
  const hasErrors = Object.keys(errors).length > 0;
  // Each try brings a new `errors`, so the message is brought into view every time.
  useEffect(() => {
    if (Object.keys(errors).length > 0) problems.current?.focus();
  }, [errors]);

  return (
    <>
      <div className="mt-4 grid max-w-[68ch] gap-3">
        <p className="whitespace-pre-line">{w.intro}</p>
        <p className="rounded-lg border-2 border-[#B3261E] p-4 font-medium whitespace-pre-line dark:border-[#F2B8B5]">{w.emergency}</p>
        <p className="whitespace-pre-line">{w.factual}</p>
        <p>
          <strong>Who sees this:</strong> your name, email address and answers go to everyone who holds Limicon's Admin
          role.{" "}
          {shown("private") && (
            <>
              If your report is about an admin, tag them with @ under People involved and tick <q>{w.private}</q>, and
              they won't see it.{" "}
            </>
          )}
          Reports are kept as a lasting record, and personal information is
          handled under the{" "}
          <a href="/privacy" target="_blank" rel="noopener" className="underline">
            Privacy Policy<span className="sr-only"> (opens in a new tab)</span>
          </a>
          .
        </p>
        <p>For immediate help with harassment, or to reach the Organizing Team another way, email {teamLink}.</p>
      </div>

      <details open className={`${card} mt-6`}>
        <summary className="cursor-pointer text-xl font-semibold">Our Code of Conduct</summary>
        <div className="mt-4">
          {conduct ? (
            <>
              <RichText doc={conduct} className="max-w-[68ch]" />
              <p className="mt-4 text-sm opacity-80">{conductUpdated}</p>
            </>
          ) : (
            <CodeOfConduct />
          )}
        </div>
      </details>

      <p className="mt-6 text-sm">{star} marks a question that needs an answer.</p>
      {hasErrors && (
        <p ref={problems} role="alert" tabIndex={-1} className="mt-4 scroll-mt-4 font-semibold text-[#B3261E] outline-none dark:text-[#F2B8B5]">
          Your report hasn't been sent yet. Some answers need a look. They're marked below.
        </p>
      )}

      <Form method="post" className="mt-4 grid gap-6" noValidate onSubmit={preview ? (event) => event.preventDefault() : undefined}>
        {hasQuestions("followUp", ["contactBy"]) && <Heading>{w["followUp.heading"]}</Heading>}
        {shown("contactBy") && (
          <Choices
            name="contactBy"
            legend={w.contactBy!}
            help={email ? `Your email address is ${email}.` : undefined}
            options={relabel(CONTACT_OPTIONS, w, "contactBy")}
            onChange={setContactBy}
            errors={errors}
            required
          />
        )}
        {shown("contactBy") && contactBy === "phone" && (
          <ShortText name="phone" label={w.phone!} type="tel" autoComplete="tel" max={50} errors={errors} required />
        )}
        <AddedQuestions slot="followUp" />
        <AddedSections slot="followUp" />

        {hasQuestions("whenWhere", ["occurredOn", "occurredTime", "place", "placeDetails"]) && <Heading>{w["whenWhere.heading"]}</Heading>}
        {shown("occurredOn") && (
          <ShortText name="occurredOn" label={w.occurredOn!} help={w["occurredOn.help"]} type="date" max={today} errors={errors} required />
        )}
        {shown("occurredTime") && (
          <ShortText name="occurredTime" label={w.occurredTime!} help={`If you know it, in your time zone: ${zone}.`} type="time" errors={errors} />
        )}
        {shown("place") && (
          <Choices name="place" legend={w.place!} options={relabel(PLACE_OPTIONS, w, "place")} other onChange={setPlace} errors={errors} required />
        )}
        {shown("placeDetails") && <ShortText name="placeDetails" label={w.placeDetails!} help={w["placeDetails.help"]} max={SHORT_MAX} errors={errors} />}
        <AddedQuestions slot="whenWhere" />
        <AddedSections slot="whenWhere" />

        {hasQuestions("kind", ["types"]) && <Heading>{w["kind.heading"]}</Heading>}
        {shown("types") && (
          <Choices
            name="types"
            legend={w.types!}
            help={w["types.help"]}
            options={relabel(TYPE_OPTIONS, w, "types")}
            multiple
            other
            errors={errors}
            required
          />
        )}
        <AddedQuestions slot="kind" />
        <AddedSections slot="kind" />

        {hasQuestions("people", ["affected", "affectedNames", "affectedRoles", "othersNames", "othersRoles", "witnesses", "private"]) && (
          <Heading>{w["people.heading"]}</Heading>
        )}
        {shown("people.intro") && <p className="max-w-[68ch] whitespace-pre-line">{w["people.intro"]}</p>}
        {shown("people.tags") && <p className="max-w-[68ch] whitespace-pre-line">{w["people.tags"]}</p>}
        {shown("affected") && <Choices name="affected" legend={w.affected!} options={relabel(AFFECTED_OPTIONS, w, "affected")} errors={errors} required />}
        {shown("affectedNames") && <NamesText name="affectedNames" label={w.affectedNames!} errors={errors} />}
        {shown("affectedRoles") && (
          <Choices name="affectedRoles" legend={w.affectedRoles!} help={w["roles.help"]} options={relabel(rolesAt(ROLE_OPTIONS, place), w, "role")} multiple errors={errors} required />
        )}
        {shown("othersNames") && <NamesText name="othersNames" label={w.othersNames!} errors={errors} />}
        {shown("othersRoles") && (
          <Choices name="othersRoles" legend={w.othersRoles!} help={w["roles.help"]} options={relabel(rolesAt(OTHERS_ROLE_OPTIONS, place), w, "role")} multiple errors={errors} required />
        )}
        {shown("witnesses") && <NamesText name="witnesses" label={w.witnesses!} errors={errors} />}
        {shown("private") && <Checkbox name="private" label={w.private!} help={w["private.help"]} errors={errors} />}
        <AddedQuestions slot="people" />
        <AddedSections slot="people" />

        <Heading>{w["happened.heading"]}</Heading>
        <LongText name="description" label={w.description!} help={w["description.help"]} rows={8} errors={errors} required />
        {shown("leadUp") && <LongText name="leadUp" label={w.leadUp!} errors={errors} />}
        {shown("askedToStop") && (
          <Choices
            name="askedToStop"
            legend={w.askedToStop!}
            help={w["askedToStop.help"]}
            options={relabel(STOP_OPTIONS, w, "askedToStop")}
            errors={errors}
          />
        )}
        {shown("actionTaken") && <LongText name="actionTaken" label={w.actionTaken!} help={w["actionTaken.help"]} errors={errors} />}
        {shown("evidence") && (
          <LongText
            name="evidence"
            label={w.evidence!}
            help={
              <>
                Tell us what there is and where it's kept. You can't attach files here, so email screenshots to {teamLink}{" "}
                and say they're for your incident report. Anyone on the team who can open that inbox can see them.
                Admins can't see private chats, so they'll need a screenshot to see a message.
              </>
            }
            rows={3}
            errors={errors}
          />
        )}
        <AddedQuestions slot="happened" />
        <AddedSections slot="happened" />

        {hasQuestions("next", ["resolutionAttempted", "resolved", "preferences", "comments"]) && <Heading>{w["next.heading"]}</Heading>}
        {shown("resolutionAttempted") && (
          <Choices name="resolutionAttempted" legend={w.resolutionAttempted!} options={relabel(YES_NO_OPTIONS, w, "yesNo")} errors={errors} required />
        )}
        {shown("resolved") && <Choices name="resolved" legend={w.resolved!} options={relabel(YES_NO_OPTIONS, w, "yesNo")} errors={errors} required />}
        {shown("next.intro") && <p className="max-w-[68ch] whitespace-pre-line">{w["next.intro"]}</p>}
        {shown("preferences") && (
          <Choices name="preferences" legend={w.preferences!} help="Check all that apply." options={relabel(PREFERENCE_OPTIONS, w, "preferences")} multiple errors={errors} required />
        )}
        {shown("comments") && <LongText name="comments" label={w.comments!} errors={errors} />}
        <AddedQuestions slot="next" />
        <AddedSections slot="next" />

        <div>
          <button type="submit" disabled={busy || preview} className={primaryButton}>{busy ? "Sending…" : "Send report"}</button>
          <p className="mt-2 text-sm">{preview ? "This is a preview, so it can't be sent." : "You can't edit a report after sending it."}</p>
        </div>
      </Form>
    </>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-2 text-xl font-semibold">{children}</h2>;
}

type Question = { name: string; help?: React.ReactNode; errors: Errors; required?: boolean };

/** Ties a question's help and problem to its answer box, for screen readers. */
function describe({ name, help, errors }: Question) {
  return [help && `${name}-help`, errors[name] && `${name}-error`].filter(Boolean).join(" ") || undefined;
}

function Help({ name, help }: Question) {
  return help ? <span id={`${name}-help`} className="block text-sm opacity-80">{help}</span> : null;
}

function Problem({ name, errors }: Question) {
  return errors[name] ? <span id={`${name}-error`} className={errorText}>{errors[name]}</span> : null;
}

/** Radio buttons, or checkboxes when `multiple`, with a box to write in when `other`. */
function Choices({ legend, options, multiple = false, other = false, onChange, ...question }: Question & {
  legend: string;
  options: readonly Option[];
  multiple?: boolean;
  other?: boolean;
  onChange?: (value: string) => void;
}) {
  const { name, required } = question;
  const otherInput = useRef<HTMLInputElement>(null);
  const type = multiple ? "checkbox" : "radio";
  return (
    <fieldset className={card} aria-describedby={describe(question)}>
      <legend className="float-left w-full font-medium">
        {legend}
        {required && <>{star}<span className="sr-only"> (required)</span></>}
      </legend>
      <div className="clear-left grid gap-2 pt-2">
        <Help {...question} />
        {options.map((option) => (
          <label key={option.key} className="flex items-start gap-3">
            <input type={type} name={name} value={option.key} onChange={() => onChange?.(option.key)} className="mt-1 size-4 shrink-0" />
            <span>{option.label}</span>
          </label>
        ))}
        {other && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-3">
              <input
                ref={otherInput}
                type={type}
                {...(multiple ? { name: `${name}OtherOn` } : { name, value: "other" })}
                onChange={() => onChange?.("other")}
                className="size-4 shrink-0"
              />
              <span>Other:</span>
            </label>
            <input
              type="text"
              name={`${name}Other`}
              aria-label={`${legend} Other`}
              maxLength={SHORT_MAX}
              // Writing here chooses Other, so what's written is never left out.
              onInput={(event) => {
                if (!event.currentTarget.value.trim() || !otherInput.current) return;
                otherInput.current.checked = true;
                // Setting `checked` in code doesn't fire the radio's own change.
                onChange?.("other");
              }}
              className={`${inputClass} max-w-sm flex-1`}
            />
          </div>
        )}
        <Problem {...question} />
      </div>
    </fieldset>
  );
}

/**
 * Names, where typing "@" suggests members to tag. Each tag's id is posted as `<name>Mention`;
 * tags notify nobody.
 */
function NamesText({ label, ...question }: Question & { label: string }) {
  const { name, errors } = question;
  return (
    <div className={`${card} grid gap-2`}>
      <MentionTextarea
        name={name}
        id={name}
        label={label}
        labelClassName="mb-2 block font-medium"
        mentionName={`${name}Mention`}
        canMentionEveryone={false}
        rows={2}
        maxLength={SHORT_MAX}
        describedBy={describe(question)}
        invalid={Boolean(errors[name])}
        className={inputClass}
      />
      <Problem {...question} />
    </div>
  );
}

function Checkbox({ label, ...question }: Question & { label: string }) {
  const { name } = question;
  return (
    <div className={`${card} grid gap-2`}>
      <label className="flex items-start gap-3 font-medium">
        <input type="checkbox" name={name} aria-describedby={describe(question)} className="mt-1 size-4 shrink-0" />
        <span>{label}</span>
      </label>
      <Help {...question} />
      <Problem {...question} />
    </div>
  );
}

/** A one-line answer. `max` is the latest date for a date, and the most characters for text. */
function ShortText({ label, type = "text", max, autoComplete, ...question }: Question & {
  label: string;
  type?: "text" | "tel" | "date" | "time";
  max?: number | string;
  autoComplete?: string;
}) {
  const { name, required, errors } = question;
  return (
    <div className={`${card} grid gap-2`}>
      <label htmlFor={name} className="block font-medium">{label}{required && star}</label>
      <Help {...question} />
      <input
        id={name}
        name={name}
        type={type}
        required={required}
        autoComplete={autoComplete}
        {...(type === "date" ? { max } : { maxLength: typeof max === "number" ? max : undefined })}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(question)}
        className={`${inputClass} ${type === "text" ? "" : "max-w-xs"}`}
      />
      <Problem {...question} />
    </div>
  );
}

function LongText({ label, rows = 4, ...question }: Question & { label: string; rows?: number }) {
  const { name, required, errors } = question;
  return (
    <div className={`${card} grid gap-2`}>
      <label htmlFor={name} className="block font-medium">{label}{required && star}</label>
      <Help {...question} />
      <textarea
        id={name}
        name={name}
        rows={rows}
        required={required}
        maxLength={LONG_MAX}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(question)}
        className={inputClass}
      />
      <Problem {...question} />
    </div>
  );
}
