import { useEffect, useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";

import { card, FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ImageUploadField } from "~/components/image-upload-field";
import { RichTextEditor } from "~/components/rich-text-editor";
import { checkEventForm, EVENT_NAME_MAX, TEASER_MAX, type EventInput } from "~/lib/admin-forms";
import { currentEdition } from "~/lib/current-edition.server";
import { getEventDetails, saveEventDetails } from "~/lib/event.server";
import { MEDIA_KEY } from "~/lib/media";
import { readRichText, type RichDoc } from "~/lib/rich-text";
import { instantToZoned, isValidTimeZone, timeZoneNames, zonedToInstant } from "~/lib/zoned-time";
import type { Route } from "./+types/limicon-event";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Event Info · Limicon · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { services, edition } = await currentEdition(context);
  const event = await getEventDetails(services.db(), edition.id);
  const zoned = (at: Date | null, zone: string | null) => (at && zone ? instantToZoned(at, zone) : { date: "", time: "" });
  const start = zoned(event.startsAt, event.startTimeZone);
  const end = zoned(event.endsAt, event.endTimeZone);
  const eventInput: EventInput = {
    name: event.name ?? `Limicon ${edition.year}`,
    teaser: event.teaser ?? "",
    startDate: start.date,
    startTime: start.time,
    startTimeZone: event.startTimeZone ?? "",
    endDate: end.date,
    endTime: end.time,
    endTimeZone: event.endTimeZone ?? "",
    imageKey: event.imageKey ?? "",
    about: "",
  };
  return { eventInput, about: event.about, timeZones: timeZoneNames(), saved: new URL(request.url).searchParams.has("saved") };
}

type ActionData = { input: EventInput; about: RichDoc | null; errors: Partial<Record<keyof EventInput, string>> };

export async function action({ request, context }: Route.ActionArgs) {
  const { services, edition } = await currentEdition(context);
  const form = await request.formData();
  if (form.get("intent") !== "event") throw data("Unknown action", { status: 400 });
  const result = checkEventForm(form, {
    toInstant: zonedToInstant,
    isZone: isValidTimeZone,
    isImageKey: (key) => MEDIA_KEY.test(key),
    cleanAbout: readRichText,
  });
  if (!result.ok) {
    return data<ActionData>({ input: result.input, about: readRichText(result.input.about), errors: result.errors }, { status: 400 });
  }
  const replaced = await saveEventDetails(services.db(), edition.id, result.values);
  // The old image is no longer shown anywhere once the new one is saved.
  if (replaced) await services.media.delete(replaced);
  throw redirect("/admin/limicon/event?saved=event");
}

/** Limicon → Event Info: the event as the public sees it (PUB-2). */
export default function LimiconEvent({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {loaderData.saved && !actionData && <Notice>Event saved. The home page shows the changes now.</Notice>}
      <EventForm
        initial={actionData?.input ?? loaderData.eventInput}
        about={actionData ? actionData.about : loaderData.about}
        errors={actionData?.errors ?? {}}
        timeZones={loaderData.timeZones}
        busy={busy}
      />
    </>
  );
}

/**
 * The event's public details: name, teaser, start and end with their zones, image and About.
 * Cancel puts back what was last saved.
 */
function EventForm({
  initial,
  about,
  errors,
  timeZones,
  busy,
}: {
  initial: EventInput;
  about: RichDoc | null;
  errors: Partial<Record<keyof EventInput, string>>;
  timeZones: string[];
  busy: boolean;
}) {
  // Bumping the version remounts the form, discarding unsaved edits.
  const [version, setVersion] = useState(0);
  const [browserZone, setBrowserZone] = useState("");
  useEffect(() => setBrowserZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""), []);
  const err = (name: keyof EventInput) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  const whenProps = { initial, errors, timeZones, browserZone };

  return (
    <Form method="post" className={`${card} grid gap-6`} key={`${version}-${JSON.stringify(initial)}`}>
      <input type="hidden" name="intent" value="event" />
      <h2 className="text-lg font-semibold">The event</h2>
      <div>
        <label htmlFor="name" className="block font-medium">Name</label>
        <input id="name" name="name" maxLength={EVENT_NAME_MAX} defaultValue={initial.name} className={`${inputClass} mt-1`} {...err("name")} />
        <FieldError id="name-error" message={errors.name} />
      </div>
      <div>
        <label htmlFor="teaser" className="block font-medium">Teaser</label>
        <p className="text-sm opacity-80">One line under the name, such as what it is and when.</p>
        <input id="teaser" name="teaser" maxLength={TEASER_MAX} defaultValue={initial.teaser} className={`${inputClass} mt-1`} {...err("teaser")} />
        <FieldError id="teaser-error" message={errors.teaser} />
      </div>
      <WhenFields which="start" legend="Starts" {...whenProps} />
      <WhenFields which="end" legend="Ends" {...whenProps} />
      <p className="-mt-3 text-sm opacity-80">
        Visitors see these times in their own time zone. Hosts can publish sessions on the days from the start to the end.
      </p>
      <div>
        <p className="font-medium">Event image</p>
        <div className="mt-2">
          <ImageUploadField name="imageKey" initialKey={initial.imageKey || null} label="The event image" />
        </div>
        <FieldError id="imageKey-error" message={errors.imageKey} />
      </div>
      <div>
        <p id="about-label" className="font-medium">About</p>
        <div className="mt-2">
          <RichTextEditor name="about" initial={about} label="About the event" />
        </div>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-brand-e2e8e9 pt-4 dark:border-brand-24363b">
        <button type="submit" disabled={busy} className={primaryButton}>Save</button>
        <button type="button" disabled={busy} onClick={() => setVersion((v) => v + 1)} className={secondaryButton}>
          Cancel
        </button>
      </div>
    </Form>
  );
}

/** A date, time and zone for the event's start or end. The zone starts as the browser's. */
function WhenFields({
  which,
  legend,
  initial,
  errors,
  timeZones,
  browserZone,
}: {
  which: "start" | "end";
  legend: string;
  initial: EventInput;
  errors: Partial<Record<keyof EventInput, string>>;
  timeZones: string[];
  browserZone: string;
}) {
  const err = (name: keyof EventInput) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});
  const zoneDefault = (zone: string) => zone || (timeZones.includes(browserZone) ? browserZone : "");
  return (
    <fieldset className="grid gap-3 sm:grid-cols-[10rem_8rem_1fr]">
      <legend className="mb-1 font-medium">{legend}</legend>
      <div>
        <label htmlFor={`${which}Date`} className="block text-sm">Date</label>
        <input id={`${which}Date`} name={`${which}Date`} type="date" defaultValue={initial[`${which}Date`]} className={`${inputClass} mt-1`} {...err(`${which}Date`)} />
      </div>
      <div>
        <label htmlFor={`${which}Time`} className="block text-sm">Time</label>
        <input id={`${which}Time`} name={`${which}Time`} type="time" defaultValue={initial[`${which}Time`]} className={`${inputClass} mt-1`} {...err(`${which}Time`)} />
      </div>
      <div>
        <label htmlFor={`${which}TimeZone`} className="block text-sm">Time zone</label>
        <select
          key={browserZone}
          id={`${which}TimeZone`}
          name={`${which}TimeZone`}
          defaultValue={zoneDefault(initial[`${which}TimeZone`])}
          className={`${inputClass} mt-1`}
          {...err(`${which}TimeZone`)}
        >
          <option value="">Choose a time zone</option>
          {timeZones.map((zone) => (
            <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-3">
        <FieldError id={`${which}Date-error`} message={errors[`${which}Date`]} />
        <FieldError id={`${which}Time-error`} message={errors[`${which}Time`]} />
        <FieldError id={`${which}TimeZone-error`} message={errors[`${which}TimeZone`]} />
      </div>
    </fieldset>
  );
}
