import { data, redirect, useNavigation } from "react-router";

import { Notice } from "~/components/admin-ui";
import { EventForm } from "~/components/event-form";
import { readEventInput, type EventInput } from "~/lib/admin-forms";
import { editionFor } from "~/lib/current-edition.server";
import { getEventDetails, readEventForm, saveEventDetails } from "~/lib/event.server";
import { eventYear, moveToYear } from "~/lib/limicon-events.server";
import { readRichText, type RichDoc } from "~/lib/rich-text";
import { instantToZoned, timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/limicon-event";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Event Info · Limicon · Admin · Limicon" }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const event = await getEventDetails(services.db(), edition.id);
  const zoned = (at: Date | null, zone: string | null) => (at && zone ? instantToZoned(at, zone) : { date: "", time: "" });
  const start = zoned(event.startsAt, event.startTimeZone);
  const end = zoned(event.endsAt, event.endTimeZone);
  const eventInput: EventInput = {
    name: event.name ?? "",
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
  return { eventInput, about: event.about, timeZones: timeZoneNames(), saved: new URL(request.url).searchParams.get("saved"), current: edition.current };
}

type ActionData = { input: EventInput; about: RichDoc | null; errors: Partial<Record<keyof EventInput, string>> };

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, edition, path } = await editionFor(context, params.year);
  const form = await request.formData();
  if (form.get("intent") !== "event") throw data("Unknown action", { status: 400 });
  const result = readEventForm(form);
  if (!result.ok) {
    return data<ActionData>({ input: result.input, about: readRichText(result.input.about), errors: result.errors }, { status: 400 });
  }
  const refuse = (startDate: string) =>
    data<ActionData>({ input: readEventInput(form), about: result.values.about, errors: { startDate } }, { status: 400 });
  let to = path;
  if (!edition.live) {
    // Its year follows its start until it's live, when tickets and sessions belong to that year.
    const year = eventYear(result.values);
    if (year === null) return refuse("Enter when it starts, which sets its year.");
    if (year !== edition.year) {
      if ((await moveToYear(services.db(), edition.id, year)) === "taken") return refuse(`There's already an event in ${year}.`);
      to = `/admin/limicon/${year}`;
    }
  }
  const replaced = await saveEventDetails(services.db(), edition.id, result.values);
  // The old image is no longer shown anywhere once the new one is saved.
  if (replaced) await services.media.delete(replaced);
  throw redirect(`${to}/event?saved=event`);
}

/** Limicon Events → Event Info: the event as the public sees it (PUB-2). */
export default function LimiconEvent({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      {loaderData.saved && !actionData && (
        <Notice>
          {loaderData.saved === "created"
            ? "Event created. Set up its tickets, discounts, settings, member links and Stitchfest in the tabs above, then make it live under Settings."
            : loaderData.current ? "Event saved. The link you share shows the changes now." : "Event saved."}
        </Notice>
      )}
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
