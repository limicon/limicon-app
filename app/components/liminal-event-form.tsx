import { useEffect, useState } from "react";
import { Form, useNavigation } from "react-router";

import { FieldError, inputClass } from "~/components/admin-ui";
import { CoHostField } from "~/components/co-host-field";
import { ConfirmButton } from "~/components/confirm-button";
import { RichTextEditor } from "~/components/rich-text-editor";
import { editorStart } from "~/components/session-editor";
import type { Person, SessionFormInput } from "~/lib/session-form";

type Errors = Partial<Record<string, string>>;

/**
 * Liminal Calendar's event form: adding an event (LIM-12), or editing one between Limicons
 * (LIM-16), with the details hosts change during the year. Limicon's session types,
 * recording and assistant questions aren't on it, and an edit keeps them as saved. It posts the
 * session form's field names, so the server checks it with the same rules.
 */
export function LiminalEventForm({
  initial,
  errors,
  timeZones,
  hostId,
  laterDates = 0,
  isNew = false,
}: {
  initial: SessionFormInput;
  errors: Errors;
  timeZones: string[];
  /** The event's host, who can't also be a co-host. */
  hostId: string;
  /** How many of the series' dates come after this one. */
  laterDates?: number;
  /** A new event: it can repeat, and is published rather than saved. */
  isNew?: boolean;
}) {
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [timeZone, setTimeZone] = useState(initial.timeZone);
  const [inPerson, setInPerson] = useState(initial.sessionTypes.includes("in_person"));
  const [repeat, setRepeat] = useState(initial.repeat);
  const [noEnd, setNoEnd] = useState(initial.repeatNoEnd);
  // A new event starts in the host's own time zone, which only the browser knows.
  useEffect(() => {
    if (!isNew || errors.timeZone) return;
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browserZone && timeZones.includes(browserZone)) setTimeZone(browserZone);
    // Only when the form first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const invalid = (name: string) =>
    errors[name] ? { "aria-invalid": true as const, "aria-errormessage": `${name}-error` } : {};
  const label = "block font-medium";
  const listed = Object.entries(errors).filter(([, message]) => message);
  return (
    <Form method="post" className="mt-6 grid gap-6" noValidate>
      {listed.length > 0 && (
        <div role="alert" className="rounded-lg border border-[#B3261E] bg-[#FCEEEE] p-4 text-[#5C1410] dark:bg-[#3A1513] dark:text-[#F2B8B5]">
          <p className="font-semibold">Fix {listed.length === 1 ? "this" : "these"} to save:</p>
          <ul className="mt-1 list-disc pl-5">
            {listed.map(([name, message]) => (
              <li key={name}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <label htmlFor="title" className={label}>
          Title
        </label>
        <input id="title" name="title" defaultValue={initial.title} maxLength={120} required className={`mt-1 ${inputClass}`} {...invalid("title")} />
        <FieldError id="title-error" message={errors.title} />
      </div>

      <div>
        <p className={label}>Description</p>
        <p id="description-help" className="text-sm opacity-80">
          What happens, who it's for, and anything to bring or prepare.
        </p>
        <div className="mt-1">
          <RichTextEditor name="description" initial={editorStart(initial.description)} label="Description" describedBy="description-help" basic />
        </div>
        <FieldError id="description-error" message={errors.description} />
      </div>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-lg font-semibold">When</legend>
        <div>
          <label htmlFor="date" className={label}>
            Date
          </label>
          <input id="date" name="date" type="date" defaultValue={initial.date} required className={`mt-1 ${inputClass}`} {...invalid("date")} />
          <FieldError id="date-error" message={errors.date} />
        </div>
        <div>
          <label htmlFor="start" className={label}>
            Start time
          </label>
          <input id="start" name="start" type="time" defaultValue={initial.start} required className={`mt-1 ${inputClass}`} {...invalid("start")} />
          <FieldError id="start-error" message={errors.start} />
        </div>
        <div>
          <label htmlFor="lengthMinutes" className={label}>
            Length in minutes
          </label>
          <input
            id="lengthMinutes"
            name="lengthMinutes"
            type="number"
            min={15}
            step={5}
            defaultValue={initial.lengthMinutes || "60"}
            required
            className={`mt-1 ${inputClass}`}
            {...invalid("lengthMinutes")}
          />
          <FieldError id="lengthMinutes-error" message={errors.lengthMinutes} />
        </div>
        <div>
          <label htmlFor="timeZone" className={label}>
            Time zone
          </label>
          <select id="timeZone" name="timeZone" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} className={`mt-1 ${inputClass}`} {...invalid("timeZone")}>
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replaceAll("_", " ")}
              </option>
            ))}
          </select>
          <FieldError id="timeZone-error" message={errors.timeZone} />
        </div>
        {isNew && (
          <div className="sm:col-span-2">
            <label htmlFor="repeat" className={label}>
              Repeats
            </label>
            <select id="repeat" name="repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={`mt-1 ${inputClass} sm:max-w-xs`}>
              <option value="">Doesn't repeat</option>
              <option value="weekly">Every week</option>
              <option value="biweekly">Every two weeks</option>
            </select>
            {repeat && (
              <div className="mt-3 flex flex-wrap items-end gap-4">
                <label className="flex items-center gap-2">
                  <input type="checkbox" name="repeatNoEnd" checked={noEnd} onChange={(e) => setNoEnd(e.target.checked)} />
                  No end date
                </label>
                {!noEnd && (
                  <div>
                    <label htmlFor="repeatUntil" className={label}>
                      Last date
                    </label>
                    <input id="repeatUntil" name="repeatUntil" type="date" defaultValue={initial.repeatUntil} className={`mt-1 ${inputClass}`} {...invalid("repeatUntil")} />
                  </div>
                )}
              </div>
            )}
            <FieldError id="repeatUntil-error" message={errors.repeatUntil ?? errors.repeat} />
          </div>
        )}
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-2 text-lg font-semibold">Where</legend>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-2">
            <input type="radio" name="inPerson" value="no" checked={!inPerson} onChange={() => setInPerson(false)} />
            Online
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="inPerson" value="yes" checked={inPerson} onChange={() => setInPerson(true)} />
            In person
          </label>
        </div>
        {inPerson ? (
          <>
            <div>
              <label htmlFor="city" className={label}>
                City
              </label>
              <input id="city" name="city" defaultValue={initial.city} className={`mt-1 ${inputClass}`} />
            </div>
            <div>
              <label htmlFor="venueNote" className={label}>
                Where exactly
              </label>
              <p id="venueNote-help" className="text-sm opacity-80">
                Only people going see this.
              </p>
              <textarea id="venueNote" name="venueNote" rows={3} defaultValue={initial.venueNote} aria-describedby="venueNote-help" className={`mt-1 ${inputClass}`} />
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="meetingLink" className={label}>
              Meeting link
            </label>
            <p id="meetingLink-help" className="text-sm opacity-80">
              Only people going see it. You can add it later.
            </p>
            <input
              id="meetingLink"
              name="meetingLink"
              type="url"
              defaultValue={initial.meetingLink}
              placeholder="https://"
              aria-describedby="meetingLink-help"
              className={`mt-1 ${inputClass}`}
              {...invalid("meetingLink")}
            />
            <FieldError id="meetingLink-error" message={errors.meetingLink} />
          </div>
        )}
      </fieldset>

      <div>
        <p className={label} id="coHosts-label">
          Co-hosts
        </p>
        <p id="coHosts-help" className="text-sm opacity-80">
          Type @ and a name to add someone with an account. Co-hosts can edit the event and become Liminal hosts.
        </p>
        <CoHostField
          initial={initial.coHosts as Person[]}
          excludeIds={[hostId]}
          error={errors.coHosts}
          describedBy="coHosts-label coHosts-help"
          searchUrl="/liminal/host/people"
        />
      </div>

      {laterDates > 0 && (
        <label className="flex items-start gap-2 rounded-lg border border-[#CBB9DD] bg-white p-3 dark:border-[#4A3A58] dark:bg-[#211829]">
          <input type="checkbox" name="applyToLater" defaultChecked className="mt-1" />
          <span>
            <span className="block font-medium">Also change the {laterDates} later date{laterDates === 1 ? "" : "s"} of this event</span>
            <span className="block text-sm opacity-80">
              Each one gets the same details, start time and length. Moving this date to another day moves them by the same number of days.
            </span>
          </span>
        </label>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" name="intent" value="save" disabled={busy} className="rounded-lg bg-[#3E2A57] px-5 py-2.5 font-semibold text-white disabled:opacity-60 dark:bg-[#E4D6F3] dark:text-[#3E2A57]">
          {isNew ? "Publish" : "Save"}
        </button>
        {!isNew && (
          <ConfirmButton
            name="intent"
            value="delete"
            message="Delete this date of the event? People who RSVPed lose their place."
            className="rounded-lg border border-[#B3261E] px-5 py-2.5 font-semibold text-[#B3261E] dark:border-[#F2B8B5] dark:text-[#F2B8B5]"
          >
            Delete this date
          </ConfirmButton>
        )}
      </div>
    </Form>
  );
}
