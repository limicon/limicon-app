import { useEffect, useRef, useState } from "react";
import { Form, Link, redirect, useNavigation } from "react-router";

import { card, inputClass, primaryButton } from "~/components/admin-ui";
import { RichText } from "~/components/rich-text";
import { CodeOfConduct } from "~/content/policies";
import { servicesContext } from "~/context";
import { zoneName } from "~/lib/format-time";
import {
  AFFECTED_OPTIONS,
  CONTACT_OPTIONS,
  INCIDENT_QUESTIONS as Q,
  LONG_MAX,
  OTHERS_ROLE_OPTIONS,
  parseIncident,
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
import { submitIncident } from "~/lib/incidents.server";
import { getSiteDocument, lastUpdatedLabel } from "~/lib/site-documents.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { instantToZoned } from "~/lib/zoned-time";
import type { Route } from "./+types/incident";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Incident Report · Members · Limicon" }];
}

/** The Code of Conduct comes from the same place as its public page, so the two always match. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [conduct, { zone }] = await Promise.all([
    getSiteDocument(db, "conduct"),
    getViewerZone(db, services.viewer!.userId, request.headers.get("Cookie")),
  ]);
  return {
    sent: new URL(request.url).searchParams.has("sent"),
    conduct: conduct?.body ?? null,
    conductUpdated: conduct?.body ? lastUpdatedLabel(conduct.updatedAt) : null,
    email: services.viewer!.email ?? null,
    zone: zoneName(zone),
    today: instantToZoned(new Date(), zone).date,
  };
}

/** Sends the signed-in member's report to the admins. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const { zone } = await getViewerZone(db, userId, request.headers.get("Cookie"));
  const parsed = parseIncident(await request.formData(), zone);
  if (!parsed.ok) return { errors: parsed.errors };
  await submitIncident(db, userId, parsed.value);
  throw redirect("/members/incident?sent=1");
}

const errorText = "block text-sm font-semibold text-[#B3261E] dark:text-[#F2B8B5]";
const star = <span aria-hidden="true" className="text-[#B3261E] dark:text-[#F2B8B5]"> *</span>;
const rolesHelp = "Check all that apply. Choose what they were doing when it happened, even if they have other roles at other times.";
const TEAM_EMAIL ="team@limicon.org";
const teamLink = <a href={`mailto:${TEAM_EMAIL}`} className="underline">{TEAM_EMAIL}</a>;

export default function IncidentPage({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div>
      <p className="text-sm"><Link to="/members" className="underline">← Home</Link></p>
      <h1 className="mt-2 text-3xl font-semibold">Incident Report</h1>
      {loaderData.sent ? <Sent /> : <IncidentForm loaderData={loaderData} errors={actionData?.errors ?? {}} />}
    </div>
  );
}

function Sent() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={`${card} mt-6 grid gap-3`}>
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">Thank you. Your report was sent.</h2>
      <p>Limicon's admins can now read it. Your account helps us keep Limicon welcoming and safe.</p>
      <p>To send screenshots, or to add or correct something, email {teamLink} and say it's about your incident report.</p>
      <p><Link to="/members" className="underline">Back to Home</Link></p>
    </section>
  );
}

type Errors = Record<string, string>;

function IncidentForm({ loaderData, errors }: { loaderData: Route.ComponentProps["loaderData"]; errors: Errors }) {
  const { conduct, conductUpdated, email, zone, today } = loaderData;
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
        <p>
          Use this form to tell the Organizing Team about anything at Limicon, online or in person, that may go
          against our Code of Conduct, or where someone was hurt, felt unsafe or had property damaged. You can report
          something that happened to you or to someone else.
        </p>
        <p className="rounded-lg border-2 border-[#B3261E] p-4 font-medium dark:border-[#F2B8B5]">
          If anyone is in immediate danger, contact your local emergency services first. This form isn't watched
          around the clock.
        </p>
        <p>
          Describe what happened as factually as you can, rather than labeling anyone. It's fine not to know every
          detail.
        </p>
        <p>
          <strong>Who sees this:</strong> your name, email address and answers go to everyone who holds Limicon's Admin
          role. If your report is about one of them, they can read it too. Reports are kept as a lasting record, and
          personal information is handled under the{" "}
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

      <Form method="post" className="mt-4 grid gap-6" noValidate>
        <Heading>Following up</Heading>
        <Choices
          name="contactBy"
          legend={Q.contactBy}
          help={email ? `Your email address is ${email}.` : undefined}
          options={CONTACT_OPTIONS}
          onChange={setContactBy}
          errors={errors}
          required
        />
        {contactBy === "phone" && (
          <ShortText name="phone" label={Q.phone} type="tel" autoComplete="tel" max={50} errors={errors} required />
        )}

        <Heading>When and where</Heading>
        <ShortText name="occurredOn" label={Q.occurredOn} help="If it happened more than once, give the most recent date." type="date" max={today} errors={errors} required />
        <ShortText name="occurredTime" label={Q.occurredTime} help={`If you know it, in your time zone: ${zone}.`} type="time" errors={errors} />
        <Choices name="place" legend={Q.place} options={PLACE_OPTIONS} other onChange={setPlace} errors={errors} required />
        <ShortText name="placeDetails" label={Q.placeDetails} help="Such as a session's title, or a link to a post." max={SHORT_MAX} errors={errors} />

        <Heading>What kind of incident</Heading>
        <Choices
          name="types"
          legend={Q.types}
          help="Check all that apply. Many of these come from our Code of Conduct. It doesn't have to match one exactly."
          options={TYPE_OPTIONS}
          multiple
          other
          errors={errors}
          required
        />

        <Heading>People involved</Heading>
        <p className="max-w-[68ch]">If you don't know someone's name, describe them in a way that helps us know who you mean.</p>
        <Choices name="affected" legend={Q.affected} options={AFFECTED_OPTIONS} errors={errors} required />
        <ShortText name="affectedNames" label={Q.affectedNames} max={SHORT_MAX} errors={errors} />
        <Choices name="affectedRoles" legend={Q.affectedRoles} help={rolesHelp} options={rolesAt(ROLE_OPTIONS, place)} multiple errors={errors} required />
        <ShortText name="othersNames" label={Q.othersNames} max={SHORT_MAX} errors={errors} />
        <Choices name="othersRoles" legend={Q.othersRoles} help={rolesHelp} options={rolesAt(OTHERS_ROLE_OPTIONS, place)} multiple errors={errors} required />
        <ShortText name="witnesses" label={Q.witnesses} max={SHORT_MAX} errors={errors} />

        <Heading>What happened</Heading>
        <LongText name="description" label={Q.description} help="Share what you saw and heard, and the words people used if you remember them." rows={8} errors={errors} required />
        <LongText name="leadUp" label={Q.leadUp} errors={errors} />
        <Choices
          name="askedToStop"
          legend={Q.askedToStop}
          help="Our Code of Conduct expects anyone asked to stop harassing behavior to stop right away. You don't need to have asked in order to report it."
          options={STOP_OPTIONS}
          errors={errors}
        />
        <LongText name="actionTaken" label={Q.actionTaken} help="For example, a host stepped in or someone left." errors={errors} />
        <LongText
          name="evidence"
          label={Q.evidence}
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

        <Heading>What happens next</Heading>
        <Choices name="resolutionAttempted" legend={Q.resolutionAttempted} options={YES_NO_OPTIONS} errors={errors} required />
        <Choices name="resolved" legend={Q.resolved} options={YES_NO_OPTIONS} errors={errors} required />
        <p className="max-w-[68ch]">
          The Organizing Team decides what to do under the Code of Conduct. We'll consider what you'd like, but may not
          be able to follow every request. Even if we don't name you, people may be able to guess who made the report.
        </p>
        <Choices name="preferences" legend={Q.preferences} help="Check all that apply." options={PREFERENCE_OPTIONS} multiple errors={errors} required />
        <LongText name="comments" label={Q.comments} errors={errors} />

        <div>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Sending…" : "Send report"}</button>
          <p className="mt-2 text-sm">You can't edit a report after sending it.</p>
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
