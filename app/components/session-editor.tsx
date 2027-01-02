import { useEffect, useRef, useState } from "react";
import { Form, useNavigation } from "react-router";

import { AddedFormProvider, AddedQuestions, AddedSections } from "~/components/added-questions";
import { boxLegend } from "~/components/admin-ui";
import { CoHostField } from "~/components/co-host-field";
import { ImageUploadField } from "~/components/image-upload-field";
import { LinkedText } from "~/components/linked-text";
import { OverlapAlert } from "~/components/overlap-alert";
import { RichTextEditor } from "~/components/rich-text-editor";
import {
  AI_PERMISSIONS,
  EXPERIENCE,
  LENGTH_MAX,
  LENGTH_MIN,
  RECORDING_AUDIENCES,
  REPEATS,
  REPEATS_MAX,
  repeatRows,
  SESSION_TYPES,
  TITLE_MAX,
  type FieldErrors,
  type SessionFormInput,
} from "~/lib/session-form";
import { headingShown, NO_ADDITIONS, type AddedAnswer, type FormAdditions } from "~/lib/form-builder";
import { isRequired } from "~/lib/form-required";
import { dayHeading } from "~/lib/format-time";
import { relabel, withEdition, wordingFor, type Wording } from "~/lib/form-wording";
import { plainToRichText, type RichDoc } from "~/lib/rich-text";
import { deleteNotice, takeOffNotice, type TakeOffImpact } from "~/lib/take-off";

export type EditorStatus = "new" | "draft" | "published";

const ORIGINAL_WORDING = wordingFor("host-session", null);

/** The form's answers as one string, for telling whether anything changed since it opened. */
function snapshot(form: HTMLFormElement) {
  return JSON.stringify([...new FormData(form)].filter(([name]) => name !== "intent").map(([name, value]) => [name, String(value)]));
}

/**
 * Whether the member has changed the form since it opened. It compares the answers with how they
 * were, so undoing a change counts as unchanged. Hidden fields that the description, co-host and
 * photo fields fill in change without input events, so a MutationObserver watches them too.
 * Until the member first touches the form, whatever the fields settle to as they load becomes the
 * starting point, so an editor rewriting its value on load doesn't count as a change.
 */
function useChanged(form: React.RefObject<HTMLFormElement | null>, startChanged: boolean) {
  const [changed, setChanged] = useState(startChanged);
  useEffect(() => {
    const el = form.current;
    if (!el || startChanged) return;
    let original = snapshot(el);
    let touched = false;
    const check = () => {
      if (touched) setChanged(snapshot(el) !== original);
      // Until then, take what the fields settle to as they load as the starting point.
      else original = snapshot(el);
    };
    const touch = () => {
      touched = true;
      // After the field has handled the event.
      setTimeout(check);
    };
    const events = ["input", "change", "pointerdown", "keydown"] as const;
    for (const name of events) el.addEventListener(name, touch);
    const observer = new MutationObserver(check);
    observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["value"] });
    return () => {
      for (const name of events) el.removeEventListener(name, touch);
      observer.disconnect();
    };
  }, [form, startChanged]);
  return changed;
}

const input =
  "w-full rounded-lg border border-brand-9db5b9 bg-white px-3 py-2 dark:border-brand-3a5359 dark:bg-brand-0f1c1e aria-[invalid=true]:border-[#B3261E]";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">
      {message}
    </p>
  );
}

/** A box of questions, under its heading unless admins deleted the heading. */
function Fieldset({ legend, children }: { legend?: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-5 rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f">
      {legend && <legend className={`${boxLegend} text-lg`}>{legend}</legend>}
      {children}
    </fieldset>
  );
}

function errorProps(name: keyof SessionFormInput, errors: FieldErrors) {
  return errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {};
}

/**
 * The Host a Session form, for a new session or an existing one. Draft and publish post the same
 * fields with a different `intent`; the server checks them (SES-10).
 */
export function SessionEditor({
  initial,
  errors = {},
  status,
  year,
  timeZones,
  hostId,
  sessionId = null,
  lastDay = null,
  canRepeat = status === "new",
  keepTimeZone = status !== "new",
  takeOff = { registered: 0, ended: false },
  deleteBy,
  wording: w = ORIGINAL_WORDING,
  additions = NO_ADDITIONS,
  added = [],
  addedErrors = {},
  preview = false,
}: {
  initial: SessionFormInput;
  errors?: FieldErrors;
  status: EditorStatus;
  year: number | null;
  timeZones: string[];
  /** The session's host, who can't also be a co-host. */
  hostId: string | null;
  /** The saved session being edited. */
  sessionId?: string | null;
  /** The event's last day ("YYYY-MM-DD"), where weekly repeats stop unless the host says sooner. */
  lastDay?: string | null;
  /** Whether it asks if the session repeats: a new session, or a saved one without other dates yet. */
  canRepeat?: boolean;
  /** Whether it keeps the time zone it's given, rather than start in the host's own. */
  keepTimeZone?: boolean;
  /** For a published session, what the take-off warning describes. */
  takeOff?: TakeOffImpact;
  /** Who is editing a saved session, which shapes its Delete pop-up. A new session has no Delete. */
  deleteBy?: DeleteBy;
  /** The form's wording, as admins set it (app/lib/form-wording.ts). */
  wording?: Wording;
  /** The questions and sections admins added, and the questions they hid (app/lib/form-builder.ts). */
  additions?: FormAdditions;
  /** The session's answers to added questions. */
  added?: AddedAnswer[];
  /** Problems with those answers, by field. */
  addedErrors?: Record<string, string>;
  /** The console's preview: nothing uploads or saves. */
  preview?: boolean;
}) {
  const busy = useNavigation().state !== "idle";
  const formRef = useRef<HTMLFormElement>(null);
  // A saved draft or session starts unchanged; a new one, or one sent back with errors, doesn't.
  const changed = useChanged(formRef, status === "new" || Object.keys(errors).length > 0 || Object.keys(addedErrors).length > 0);
  const [title, setTitle] = useState(initial.title);
  const [types, setTypes] = useState(initial.sessionTypes);
  const [experience, setExperience] = useState(initial.experience);
  const [recorded, setRecorded] = useState(initial.recorded);
  const [aiAllowed, setAiAllowed] = useState(initial.aiAllowed);
  const [timeZone, setTimeZone] = useState(initial.timeZone);
  const [date, setDate] = useState(initial.date);
  const [start, setStart] = useState(initial.start);
  const [length, setLength] = useState(initial.lengthMinutes);
  const [yearRound, setYearRound] = useState(initial.yearRound);
  const [confirmTakeOff, setConfirmTakeOff] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // A new session starts in the host's own time zone, which only the browser knows.
  useEffect(() => {
    if (keepTimeZone || errors.timeZone) return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browserZone && timeZones.includes(browserZone)) setTimeZone(browserZone);
    // Only once, when the form first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inPerson = types.includes("in_person");
  const edition = year ? `Limicon ${year}` : "Limicon";
  const members = `${edition} members`;
  const titleLength = [...title].length;
  const shown = (key: string) => !additions.hidden.includes(key);
  const optional = (key: string) => !isRequired("host-session", additions, key);
  const heading = (slot: string) => headingShown("host-session", additions, slot);
  const hasErrors = Object.keys(errors).length > 0 || Object.keys(addedErrors).length > 0;
  const builtin = { sessionTypes: initial.sessionTypes, experience: initial.experience, recorded: initial.recorded, aiAllowed: initial.aiAllowed, aiPermissions: initial.aiPermissions };

  return (
    <Form ref={formRef} method="post" className="grid gap-6" noValidate onSubmit={preview ? (event) => event.preventDefault() : undefined}>
      <AddedFormProvider formId="host-session" additions={additions} saved={added} errors={addedErrors} initial={builtin} cards={false}>
      <Fieldset legend={heading("about") ? w["about.heading"] : undefined}>
        <div>
          <label htmlFor="title" className="block font-medium">{w["title.label"]}</label>
          <input
            id="title" name="title" value={title} onChange={(e) => setTitle(e.target.value)}
            maxLength={TITLE_MAX} required className={`mt-1 ${input}`} {...errorProps("title", errors)}
          />
          <p className="mt-1 text-sm" aria-live="polite">{titleLength} of {TITLE_MAX} characters</p>
          <FieldError id="title-error" message={errors.title} />
        </div>
        <div>
          <p className="block font-medium">{w["description.label"]}</p>
          <p id="description-help" className="text-sm whitespace-pre-line"><LinkedText text={w["description.help"]!} /></p>
          <div className="mt-1">
            <RichTextEditor name="description" initial={editorStart(initial.description)} label={w["description.label"]!} describedBy="description-help" basic />
          </div>
          <FieldError id="description-error" message={errors.description} />
        </div>
        {!shown("photo.label") ? (
          // A hidden question keeps the answer the session already has.
          <input type="hidden" name="imageKey" value={initial.imageKey} />
        ) : (
        <div>
          <p id="imageKey-label" className="block font-medium">{w["photo.label"]}{optional("photo.label") && <span className="font-normal"> (optional)</span>}</p>
          <p id="imageKey-help" className="text-sm whitespace-pre-line"><LinkedText text={w["photo.help"]!} /></p>
          <div className="mt-2">
            {preview ? (
              <button type="button" disabled className="rounded-lg border border-brand-15383f px-3 py-1.5 text-sm font-semibold opacity-60 dark:border-brand-8cc7d3">Upload a photo</button>
            ) : (
            <ImageUploadField
              name="imageKey"
              initialKey={initial.imageKey || null}
              label={title ? `Photo for ${title}` : "The session's photo"}
              endpoint="/upload/photo"
              uploadLabel="Upload a photo"
              help="Any photo your phone or computer can open. Next, you'll zoom and place it in the square members see."
              previewClassName="size-40 sm:size-48"
              crop="square"
              describedBy="imageKey-label imageKey-help"
            />
            )}
          </div>
          <FieldError id="imageKey-error" message={errors.imageKey} />
        </div>
        )}
        {shown("intention.label") ? (
          <div>
            <label htmlFor="intention" className="block font-medium">{w["intention.label"]}{optional("intention.label") && <span className="font-normal"> (optional)</span>}</label>
            <p id="intention-help" className="text-sm whitespace-pre-line"><LinkedText text={w["intention.help"]!} /></p>
            <textarea
              id="intention" name="intention" defaultValue={initial.intention} rows={3} className={`mt-1 ${input}`}
              aria-invalid={errors.intention ? true : undefined}
              aria-describedby={errors.intention ? "intention-help intention-error" : "intention-help"}
            />
            <FieldError id="intention-error" message={errors.intention} />
          </div>
        ) : (
          <input type="hidden" name="intention" value={initial.intention} />
        )}
        <div>
          <p id="sessionTypes-label" className="block font-medium">{w["sessionTypes.label"]} <span className="font-normal">(choose one or more)</span></p>
          <MultiSelect
            name="sessionTypes" labelledBy="sessionTypes-label" options={SESSION_TYPES} value={types} onChange={setTypes}
            placeholder="Choose session types" invalid={Boolean(errors.sessionTypes)} describedBy={errors.sessionTypes ? "sessionTypes-error" : undefined}
          />
          <FieldError id="sessionTypes-error" message={errors.sessionTypes} />
        </div>
        {shown("experience.label") ? (
          <div>
            <p id="experience-label" className="block font-medium">{w["experience.label"]} <span className="font-normal">({optional("experience.label") ? "optional, choose any" : "choose one or more"})</span></p>
            <MultiSelect
              name="experience" labelledBy="experience-label" options={EXPERIENCE} value={experience} onChange={setExperience}
              placeholder="None" invalid={Boolean(errors.experience)} describedBy={errors.experience ? "experience-error" : undefined}
            />
            <FieldError id="experience-error" message={errors.experience} />
          </div>
        ) : (
          initial.experience.map((flag) => <input key={flag} type="hidden" name="experience" value={flag} />)
        )}
        <AddedQuestions slot="about" />
      </Fieldset>
      <AddedSections slot="about" heading="legend" />

      <Fieldset legend={heading("coHosts") ? w["coHosts.heading"] : undefined}>
        <div>
          <label htmlFor="coHosts" className="block font-medium">{w["coHosts.label"]} <span className="font-normal">(optional)</span></label>
          <p id="coHosts-help" className="text-sm whitespace-pre-line"><LinkedText text={withEdition(w["coHosts.help"]!, edition)} /></p>
          <div className="mt-1">
            <CoHostField initial={initial.coHosts} excludeIds={hostId ? [hostId] : []} error={errors.coHosts} describedBy="coHosts-help" />
          </div>
          <FieldError id="coHosts-error" message={errors.coHosts} />
        </div>
        <AddedQuestions slot="coHosts" />
      </Fieldset>
      <AddedSections slot="coHosts" heading="legend" />

      <Fieldset legend={heading("when") ? w["when.heading"] : undefined}>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="date" className="block font-medium">{w["date.label"]}</label>
            <input id="date" name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${input}`} {...errorProps("date", errors)} />
            <FieldError id="date-error" message={errors.date} />
          </div>
          <div>
            <label htmlFor="start" className="block font-medium">{w["start.label"]}</label>
            <input id="start" name="start" type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} className={`mt-1 ${input}`} {...errorProps("start", errors)} />
            <FieldError id="start-error" message={errors.start} />
          </div>
          <div>
            <label htmlFor="lengthMinutes" className="block font-medium">{w["length.label"]}</label>
            <input
              id="lengthMinutes" name="lengthMinutes" type="number" inputMode="numeric" min={LENGTH_MIN} max={LENGTH_MAX} step={5}
              list="length-suggestions" defaultValue={initial.lengthMinutes} onChange={(e) => setLength(e.target.value)} className={`mt-1 ${input}`} {...errorProps("lengthMinutes", errors)}
            />
            <datalist id="length-suggestions">
              {[30, 45, 60, 75, 90, 120].map((minutes) => <option key={minutes} value={minutes} />)}
            </datalist>
            <FieldError id="lengthMinutes-error" message={errors.lengthMinutes} />
          </div>
        </div>
        <div>
          <label htmlFor="timeZone" className="block font-medium">{w["timeZone.label"]}</label>
          <p id="timeZone-help" className="text-sm whitespace-pre-line"><LinkedText text={w["timeZone.help"]!} /></p>
          <select
            id="timeZone" name="timeZone" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}
            aria-describedby="timeZone-help" className={`mt-1 ${input}`} {...errorProps("timeZone", errors)}
          >
            {timeZones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
          </select>
          <FieldError id="timeZone-error" message={errors.timeZone} />
        </div>
        {canRepeat && (
          <RepeatFields wording={w} initial={initial} errors={errors} lastDay={lastDay} first={{ title, date, start }} yearRound={yearRound} setYearRound={setYearRound} />
        )}
        <label className="flex items-start gap-3">
          <input
            type="checkbox" name="yearRound" checked={yearRound} onChange={(e) => setYearRound(e.target.checked)}
            aria-describedby="yearRound-help" className="mt-1 size-4 shrink-0"
          />
          <span>
            <span className="block font-medium">{w["yearRound.label"]}</span>
            <span id="yearRound-help" className="block text-sm whitespace-pre-line"><LinkedText text={w["yearRound.help"]!} /></span>
          </span>
        </label>
        <AddedQuestions slot="when" />
        {!preview && (
          <OverlapAlert date={date} start={start} lengthMinutes={length} timeZone={timeZone} sessionId={sessionId} published={status === "published"} />
        )}
      </Fieldset>
      <AddedSections slot="when" heading="legend" />

      <Fieldset legend={heading("where") ? w["where.heading"] : undefined}>
        {inPerson ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="city" className="block font-medium">{w["city.label"]}</label>
              <input id="city" name="city" defaultValue={initial.city} className={`mt-1 ${input}`} />
            </div>
            <div>
              <label htmlFor="venueNote" className="block font-medium">{w["venue.label"]}</label>
              <input id="venueNote" name="venueNote" defaultValue={initial.venueNote} className={`mt-1 ${input}`} />
            </div>
          </div>
        ) : (
          <div>
            <label htmlFor="meetingLink" className="block font-medium">{w["meetingLink.label"]} <span className="font-normal">(you can add it later)</span></label>
            <p id="meetingLink-help" className="text-sm whitespace-pre-line"><LinkedText text={w["meetingLink.help"]!} /></p>
            <input
              id="meetingLink" name="meetingLink" type="url" inputMode="url" placeholder="https://"
              defaultValue={initial.meetingLink} className={`mt-1 ${input}`}
              aria-describedby={errors.meetingLink ? "meetingLink-help meetingLink-error" : "meetingLink-help"}
              aria-invalid={errors.meetingLink ? true : undefined}
            />
            <FieldError id="meetingLink-error" message={errors.meetingLink} />
          </div>
        )}
        <AddedQuestions slot="where" />
      </Fieldset>
      <AddedSections slot="where" heading="legend" />

      <Fieldset legend={heading("recording") ? w["recording.heading"] : undefined}>
        <fieldset {...errorProps("recorded", errors)}>
          <legend className="font-medium">{w["recorded.label"]}</legend>
          <div className="mt-2 grid gap-2">
            <label className="flex gap-3"><input type="radio" name="recorded" value="yes" checked={recorded === "yes"} onChange={() => setRecorded("yes")} className="mt-1 size-4" /><span>{w["recorded.yes"]}</span></label>
            <label className="flex gap-3"><input type="radio" name="recorded" value="no" checked={recorded === "no"} onChange={() => setRecorded("no")} className="mt-1 size-4" /><span>{w["recorded.no"]}</span></label>
          </div>
          <FieldError id="recorded-error" message={errors.recorded} />
        </fieldset>
        {recorded === "yes" && (
          <fieldset {...errorProps("recordingAudience", errors)}>
            <legend className="font-medium">{w["audience.label"]}</legend>
            <div className="mt-2 grid gap-2">
              {RECORDING_AUDIENCES.map((audience) => (
                <label key={audience.value} className="flex gap-3">
                  <input type="radio" name="recordingAudience" value={audience.value} defaultChecked={(initial.recordingAudience || "members") === audience.value} className="mt-1 size-4" />
                  <span>
                    <span className="block font-medium">{audience.value === "members" ? members : (w[`audience.${audience.value}`] ?? audience.label)}</span>
                    <span className="block text-sm">{w[`audience.${audience.value}.help`] ?? audience.help}</span>
                  </span>
                </label>
              ))}
            </div>
            <FieldError id="recordingAudience-error" message={errors.recordingAudience} />
          </fieldset>
        )}
        <AddedQuestions slot="recording" />
      </Fieldset>
      <AddedSections slot="recording" heading="legend" />

      <Fieldset legend={heading("ai") ? w["ai.heading"] : undefined}>
        <p className="text-sm whitespace-pre-line"><LinkedText text={w["ai.intro"]!} /></p>
        <fieldset>
          <legend className="font-medium">{w["ai.label"]}</legend>
          <div className="mt-2 flex flex-wrap gap-6">
            <label className="flex gap-3"><input type="radio" name="aiAllowed" value="yes" checked={aiAllowed === "yes"} onChange={() => setAiAllowed("yes")} className="mt-1 size-4" /><span>Yes</span></label>
            <label className="flex gap-3"><input type="radio" name="aiAllowed" value="no" checked={aiAllowed !== "yes"} onChange={() => setAiAllowed("no")} className="mt-1 size-4" /><span>No</span></label>
          </div>
        </fieldset>
        {aiAllowed === "yes" && (
          <fieldset {...errorProps("aiPermissions", errors)}>
            <legend className="font-medium">{w["aiPermissions.label"]} <span className="font-normal">(choose all that apply)</span></legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {relabel(AI_PERMISSIONS.map((p) => ({ ...p, key: p.value })), w, "aiPermissions").map((permission) => (
                <label key={permission.value} className="flex gap-3">
                  <input type="checkbox" name="aiPermissions" value={permission.value} defaultChecked={initial.aiPermissions.includes(permission.value)} className="mt-1 size-4" />
                  <span>{permission.label}</span>
                </label>
              ))}
            </div>
            <FieldError id="aiPermissions-error" message={errors.aiPermissions} />
          </fieldset>
        )}
        <AddedQuestions slot="ai" />
      </Fieldset>
      <AddedSections slot="ai" heading="legend" />

      </AddedFormProvider>

      {preview ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled className="rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 opacity-60 dark:bg-warm-f3e6d7 dark:text-brand-15383f">
            Publish to the calendar
          </button>
          <button type="button" disabled className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold opacity-60 dark:border-brand-8cc7d3">Save draft</button>
          <p className="text-sm">This is a preview, so nothing here is saved.</p>
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-3">
        {status === "published" ? (
          <>
            <button
              type="submit" name="intent" value="publish" disabled={busy || !changed}
              className="rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 disabled:cursor-not-allowed disabled:bg-brand-9db5b9 disabled:text-brand-f4f7f7 dark:bg-warm-f3e6d7 dark:text-brand-15383f dark:disabled:bg-brand-3a5359 dark:disabled:text-brand-9db5b9"
            >
              {changed ? "Save changes" : <><span aria-hidden="true">✓ </span>Saved</>}
            </button>
            <button
              type="button" onClick={() => setConfirmTakeOff(true)} disabled={busy} aria-haspopup="dialog"
              className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold disabled:opacity-60 dark:border-brand-8cc7d3"
            >
              Take off the calendar
            </button>
            <TakeOffDialog open={confirmTakeOff} onClose={() => setConfirmTakeOff(false)} impact={takeOff} busy={busy} />
          </>
        ) : (
          <>
            <button type="submit" name="intent" value="publish" disabled={busy} className="rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 disabled:opacity-60 dark:bg-warm-f3e6d7 dark:text-brand-15383f">
              Publish to the calendar
            </button>
            <button
              type="submit" name="intent" value="draft" disabled={busy || !changed}
              className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold disabled:cursor-not-allowed disabled:border-brand-c9dadc disabled:bg-brand-eef3f3 disabled:text-brand-5e7377 dark:border-brand-8cc7d3 dark:disabled:border-brand-24363b dark:disabled:bg-brand-0f1c1e dark:disabled:text-brand-7f9599"
            >
              {status === "draft" && !changed ? <><span aria-hidden="true">✓ </span>Draft saved</> : "Save draft"}
            </button>
          </>
        )}
        {deleteBy && status !== "new" && (
          <>
            <button
              type="button" onClick={() => setConfirmDelete(true)} disabled={busy} aria-haspopup="dialog"
              className="rounded-lg bg-[#B3261E] px-5 py-2.5 font-semibold text-white disabled:opacity-60"
            >
              Delete
            </button>
            <DeleteDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} by={deleteBy} published={status === "published"} impact={takeOff} busy={busy} />
          </>
        )}
        {hasErrors && (
          <p role="alert" className="font-medium text-[#B3261E] dark:text-[#F2B8B5]">
            Some answers need another look. They're marked above.
          </p>
        )}
      </div>
      )}
    </Form>
  );
}

/** The editor's starting document: the saved JSON, or nothing. */
/** The description editor's starting document, from the form's saved JSON or plain text. */
export function editorStart(value: string): RichDoc | null {
  if (!value.startsWith("{")) return value ? plainToRichText(value) : null;
  try {
    return JSON.parse(value) as RichDoc;
  } catch {
    return null;
  }
}

/**
 * Whether a session repeats: weekly or every two weeks until a date, or on dates the host
 * lists. Each date becomes its own session with the same details, which the host can then edit
 * or cancel one at a time.
 */
function RepeatFields({
  wording: w,
  initial,
  errors,
  lastDay,
  first,
  yearRound,
  setYearRound,
}: {
  wording: Wording;
  initial: SessionFormInput;
  errors: FieldErrors;
  lastDay: string | null;
  /** The first session's title, date and start, which the other dates follow. */
  first: { title: string; date: string; start: string };
  /** The "continues beyond Limicon" box, which lets dates run past the event (LIM-2). */
  yearRound: boolean;
  setYearRound: (value: boolean) => void;
}) {
  const [repeat, setRepeat] = useState(initial.repeat);
  const [until, setUntil] = useState(initial.repeatUntil || lastDay || "");
  const [noEnd, setNoEnd] = useState(initial.repeatNoEnd);
  const [askYearRound, setAskYearRound] = useState(false);
  const [same, setSame] = useState(initial.sameDetails);
  // Without the box, dates stay within the event: no end date ends, and a later date comes back.
  useEffect(() => {
    if (yearRound) return;
    setNoEnd(false);
    if (lastDay && until > lastDay) setUntil(lastDay);
    // Only when the box changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearRound]);
  const pickNoEnd = (checked: boolean) => {
    if (checked && !yearRound) setAskYearRound(true);
    else setNoEnd(checked);
  };
  const open = noEnd && yearRound && (repeat === "weekly" || repeat === "biweekly");
  const [rows, setRows] = useState(() => {
    const saved = initial.extraDates.map((date, i) => ({ key: i, date, start: initial.extraStarts[i] ?? "" }));
    return saved.length ? saved : [{ key: 0, date: "", start: "" }];
  });
  const nextKey = Math.max(...rows.map((row) => row.key)) + 1;
  const setRow = (key: number, field: "date" | "start", value: string) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  // The same list, in the same order, that the server reads the boxes below against.
  const planned = repeatRows(
    { repeat, date: first.date, start: first.start, repeatUntil: until, repeatNoEnd: noEnd, yearRound, extraDates: rows.map((r) => r.date), extraStarts: rows.map((r) => r.start) },
    lastDay,
  ).slice(0, REPEATS_MAX);
  const dateMax = yearRound ? undefined : (lastDay ?? undefined);

  return (
    <div className="grid gap-4">
      <div>
        <label htmlFor="repeat" className="block font-medium">{w["repeat.label"]}</label>
        <p id="repeat-help" className="text-sm whitespace-pre-line"><LinkedText text={w["repeat.help"]!} /></p>
        <select
          id="repeat" name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)}
          className={`mt-1 sm:max-w-80 ${input}`}
          aria-describedby={errors.repeat ? "repeat-help repeat-error" : "repeat-help"}
          aria-invalid={errors.repeat ? true : undefined}
        >
          {REPEATS.map((option) => <option key={option.value} value={option.value}>{w[`repeat.${option.value || "none"}`]}</option>)}
        </select>
        <FieldError id="repeat-error" message={errors.repeat} />
      </div>

      {(repeat === "weekly" || repeat === "biweekly") && (
        <div>
          <label htmlFor="repeatUntil" className="block font-medium">Repeat until</label>
          <p id="repeatUntil-help" className="text-sm">
            {open
              ? `${repeat === "weekly" ? "Every week" : "Every two weeks"} on the same day and at the same time, with no end date. It's on Limicon's schedule for the dates during Limicon, and on Liminal Calendar after that. You can end it later from any date's page.`
              : `${repeat === "weekly" ? "Every week" : "Every two weeks"} on the same day and at the same time, up to and including this date.`}
          </p>
          {!open && (
            <input
              id="repeatUntil" name="repeatUntil" type="date" value={until} onChange={(e) => setUntil(e.target.value)} max={dateMax}
              className={`mt-1 sm:max-w-60 ${input}`}
              aria-describedby={errors.repeatUntil ? "repeatUntil-help repeatUntil-error" : "repeatUntil-help"}
              aria-invalid={errors.repeatUntil ? true : undefined}
            />
          )}
          <label className="mt-2 flex items-start gap-3">
            <input type="checkbox" name="repeatNoEnd" checked={open} onChange={(e) => pickNoEnd(e.target.checked)} className="mt-1 size-4 shrink-0" />
            <span className="font-medium">No end date</span>
          </label>
          <FieldError id="repeatUntil-error" message={errors.repeatUntil} />
          <YearRoundDialog
            open={askYearRound}
            onAnswer={(yes) => {
              setAskYearRound(false);
              if (yes) {
                setYearRound(true);
                setNoEnd(true);
              } else if (lastDay) setUntil(lastDay);
            }}
          />
        </div>
      )}

      {repeat === "custom" && (
        <fieldset {...errorProps("extraDates", errors)}>
          <legend className="font-medium">Other dates and times</legend>
          <p className="text-sm">In the same time zone as above. Each one runs for the same length.</p>
          <ul className="mt-2 grid gap-3">
            {rows.map((row, index) => (
              <li key={row.key} className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor={`extraDate-${row.key}`} className="block text-sm font-medium">Date {index + 2}</label>
                  <input
                    id={`extraDate-${row.key}`} name="extraDates" type="date" value={row.date} max={dateMax}
                    onChange={(e) => setRow(row.key, "date", e.target.value)} className={`mt-1 ${input}`}
                  />
                </div>
                <div>
                  <label htmlFor={`extraStart-${row.key}`} className="block text-sm font-medium">Start time</label>
                  <input
                    id={`extraStart-${row.key}`} name="extraStarts" type="time" step={300} value={row.start}
                    onChange={(e) => setRow(row.key, "start", e.target.value)} className={`mt-1 ${input}`}
                  />
                </div>
                {rows.length > 1 && (
                  <button
                    type="button" onClick={() => confirm(`Remove date ${index + 2}?`) && setRows(rows.filter((r) => r.key !== row.key))}
                    className="px-2 py-2 text-sm underline" aria-label={`Remove date ${index + 2}`}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button" onClick={() => setRows([...rows, { key: nextKey, date: "", start: rows.at(-1)?.start ?? "" }])}
            className="mt-3 rounded-lg border border-brand-15383f px-4 py-2 text-sm font-semibold dark:border-brand-8cc7d3"
          >
            + Add another date
          </button>
          <FieldError id="extraDates-error" message={errors.extraDates} />
        </fieldset>
      )}

      {repeat && !open && (
        <div className="grid gap-3">
          <label className="flex items-start gap-3">
            <input type="checkbox" name="sameDetails" checked={same} onChange={(e) => setSame(e.target.checked)} className="mt-1 size-4 shrink-0" />
            <span>
              <span className="block font-medium">All sessions have the same title and description</span>
              <span className="block text-sm">Uncheck it to give each date its own, such as for a series in parts.</span>
            </span>
          </label>
          {!same &&
            (planned.length === 0 ? (
              <p className="text-sm">Choose the dates above, and a title and description box for each one appears here.</p>
            ) : (
              <ol className="grid gap-4" aria-label="Each session's title and description">
                {planned.map((row, i) => (
                  <li key={i} className="grid gap-2 rounded-lg border border-brand-dce6e7 p-3 dark:border-brand-24363b">
                    <p className="font-medium">
                      Session {i + 2}
                      {/^\d{4}-\d{2}-\d{2}$/.test(row.date) && <span className="font-normal">: {dayHeading(row.date)}</span>}
                    </p>
                    <div>
                      <label htmlFor={`repeatTitle-${i}`} className="block text-sm font-medium">Title</label>
                      <input
                        id={`repeatTitle-${i}`} name="repeatTitles" maxLength={TITLE_MAX} defaultValue={initial.repeatTitles[i] ?? ""}
                        placeholder={first.title || "Same as the first session"} className={`mt-1 ${input}`}
                      />
                    </div>
                    <div>
                      <label htmlFor={`repeatDescription-${i}`} className="block text-sm font-medium">Description</label>
                      <textarea
                        id={`repeatDescription-${i}`} name="repeatDescriptions" rows={3} defaultValue={initial.repeatDescriptions[i] ?? ""}
                        placeholder="Leave empty to use the first session's description." className={`mt-1 ${input}`}
                      />
                    </div>
                  </li>
                ))}
              </ol>
            ))}
          <FieldError id="repeatTitles-error" message={errors.repeatTitles} />
          <FieldError id="repeatDescriptions-error" message={errors.repeatDescriptions} />
        </div>
      )}
    </div>
  );
}

/**
 * A drop-down list of checkboxes, for a question with several answers. The button shows what's
 * chosen; the list opens under it and closes on Escape, a click outside, or tabbing away. The
 * checkboxes stay in the form while the list is closed, so they post like any other.
 */
function MultiSelect({
  name,
  labelledBy,
  options,
  value,
  onChange,
  placeholder,
  invalid = false,
  describedBy,
}: {
  name: string;
  /** The id of the question's label. */
  labelledBy: string;
  options: readonly { value: string; label: string }[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = `${name}-options`;
  const chosen = options.filter((option) => value.includes(option.value)).map((option) => option.label);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div
      ref={wrapper}
      className="relative mt-1"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          setOpen(false);
          button.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!wrapper.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={button} type="button" onClick={() => setOpen(!open)}
        aria-expanded={open} aria-controls={listId} aria-labelledby={`${labelledBy} ${name}-summary`}
        aria-describedby={describedBy} aria-invalid={invalid || undefined}
        className={`flex items-center justify-between gap-3 text-left ${input}`}
      >
        <span id={`${name}-summary`} className={chosen.length ? "" : "text-brand-5e7377 dark:text-brand-9db5b9"}>
          {chosen.length ? chosen.join(", ") : placeholder}
        </span>
        <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {/* Takes the focus when its words are pressed. Otherwise the focus would leave the list, closing it before the click landed. */}
      <div
        id={listId} role="group" aria-labelledby={labelledBy} hidden={!open} tabIndex={-1}
        className="absolute inset-x-0 z-20 mt-1 grid gap-1 rounded-lg border border-brand-9db5b9 bg-white p-2 shadow-lg dark:border-brand-3a5359 dark:bg-brand-0f1c1e"
      >
        {options.map((option) => (
          <label key={option.value} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-brand-eef3f3 dark:hover:bg-brand-1c3a40">
            <input
              type="checkbox" name={name} value={option.value} checked={value.includes(option.value)}
              onChange={(e) => onChange(e.target.checked ? [...value, option.value] : value.filter((v) => v !== option.value))}
              className="size-4 shrink-0"
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

type DeleteBy = "host" | "admin";

/**
 * Asks before deleting a session. Hosts are told they can't undo it, and nothing mentions that
 * admins can restore it from the Archive, so hosts keep drafts with Take off the calendar rather
 * than asking the team. The console's version says admins can. A published session also says who
 * loses their place (`deleteNotice`). Its submit button skips the browser's field checks, since the
 * server deletes without reading the fields.
 */
function DeleteDialog({ open, onClose, by, published, impact, busy }: { open: boolean; onClose: () => void; by: DeleteBy; published: boolean; impact: TakeOffImpact; busy: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  const what = by === "host" ? (published ? "Your session" : "Your draft") : published ? "This session" : "This draft";
  return (
    <dialog
      ref={dialog}
      aria-labelledby="delete-title"
      aria-describedby="delete-body"
      className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="delete-title" className="text-lg font-semibold">Delete this session?</h2>
      <div id="delete-body" className="mt-2 grid gap-2">
        <p>
          {what} will be {published ? "removed from the calendar" : "deleted"}.{" "}
          {by === "host" ? "You won't be able to undo this." : "An admin can restore it from the Archive."}
        </p>
        {published && <p className="font-medium">{deleteNotice(impact)}</p>}
        {published && (
          <p>If you would like to save a draft of {by === "host" ? "your" : "this"} session, click the Take off the calendar button instead.</p>
        )}
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="submit" name="intent" value="delete" formNoValidate disabled={busy}
          className="rounded-lg bg-[#B3261E] px-5 py-2.5 font-semibold text-white disabled:opacity-60"
        >
          Delete
        </button>
        <button type="button" onClick={onClose} className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold dark:border-brand-8cc7d3">
          Cancel
        </button>
      </div>
    </dialog>
  );
}

/**
 * Asks a host who picked No end date without the "continues beyond Limicon" box whether to add
 * the session to Liminal Calendar (LIM-2). Yes ticks the box; No and Escape keep the event's last
 * day as the end, since dates after Limicon would be listed nowhere without Liminal Calendar.
 */
function YearRoundDialog({ open, onAnswer }: { open: boolean; onAnswer: (yes: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="year-round-title"
      aria-describedby="year-round-body"
      className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      onCancel={(event) => {
        event.preventDefault();
        onAnswer(false);
      }}
    >
      <h2 id="year-round-title" className="text-lg font-semibold">Add your event to Liminal Calendar?</h2>
      <p id="year-round-body" className="mt-2">
        Your event will only be listed on the Limicon calendar for the duration of Limicon. Would you like to add it to the year-round Liminal Calendar too, so it keeps going after Limicon?
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" onClick={() => onAnswer(true)} className="rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f">
          Yes, add it
        </button>
        <button type="button" onClick={() => onAnswer(false)} className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold dark:border-brand-8cc7d3">
          No, end it with Limicon
        </button>
      </div>
    </dialog>
  );
}

/**
 * Warns before a published session comes off the calendar: it's kept as a draft, and
 * `takeOffNotice` says who loses their place and who is emailed. Its submit button posts the
 * editor's form as a draft; Keep it on the calendar and Escape close it without saving.
 */
function TakeOffDialog({ open, onClose, impact, busy }: { open: boolean; onClose: () => void; impact: TakeOffImpact; busy: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="take-off-title"
      aria-describedby="take-off-body"
      className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="take-off-title" className="text-lg font-semibold">Take this session off the calendar?</h2>
      <div id="take-off-body" className="mt-2 grid gap-2">
        <p>
          It will be saved as a draft, with all its details, and you can publish it again later.
        </p>
        <p className="font-medium">{takeOffNotice(impact)}</p>
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="submit" name="intent" value="draft" disabled={busy}
          className="rounded-lg bg-[#B3261E] px-5 py-2.5 font-semibold text-white disabled:opacity-60"
        >
          Take it off
        </button>
        <button type="button" onClick={onClose} className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold dark:border-brand-8cc7d3">
          Keep it on the calendar
        </button>
      </div>
    </dialog>
  );
}
