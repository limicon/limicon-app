import { data, Link, redirect, useNavigation } from "react-router";

import { PageHeading } from "~/components/admin-ui";
import { EventForm } from "~/components/event-form";
import { servicesContext } from "~/context";
import { readEventInput, type EventInput } from "~/lib/admin-forms";
import { readEventForm } from "~/lib/event.server";
import { createLimiconEvent, eventYear } from "~/lib/limicon-events.server";
import { readRichText, type RichDoc } from "~/lib/rich-text";
import { timeZoneNames } from "~/lib/zoned-time";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-new";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Create new event · Limicon Events · Admin · Limicon" }];
}

const BLANK: EventInput = {
  name: "", teaser: "", startDate: "", startTime: "", startTimeZone: "", endDate: "", endTime: "", endTimeZone: "", imageKey: "", about: "",
};

export function loader() {
  return { timeZones: timeZoneNames() };
}

type ActionData = { input: EventInput; about: RichDoc | null; errors: Partial<Record<keyof EventInput, string>> };

/** Adds the event, not live yet, and goes on to its editing tabs. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  if (form.get("intent") !== "event") throw data("Unknown action", { status: 400 });
  const refuse = (errors: ActionData["errors"]) => {
    const input = readEventInput(form);
    return data<ActionData>({ input, about: readRichText(input.about), errors }, { status: 400 });
  };
  const result = readEventForm(form);
  if (!result.ok) return refuse(result.errors);
  const year = eventYear(result.values);
  if (year === null) return refuse({ startDate: "Enter when it starts, which sets its year." });
  if ((await createLimiconEvent(services.db(), year, result.values)) === "taken") {
    return refuse({ startDate: `There's already an event in ${year}.` });
  }
  throw redirect(`/admin/limicon/${year}/event?saved=created`);
}

/** Limicon Events → Create new event: the Event Info form, blank. Its other tabs open once it's created. */
export default function LimiconNew({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <>
      <p className="mb-2">
        <Link to="/admin/limicon" className="underline">← Limicon Events</Link>
      </p>
      <PageHeading title="Create new event">
        <p>Once it's created you can set up its tickets, discounts, settings and member links. Nothing changes on the website until you make it live.</p>
      </PageHeading>
      <EventForm
        creating
        initial={actionData?.input ?? BLANK}
        about={actionData?.about ?? null}
        errors={actionData?.errors ?? {}}
        timeZones={loaderData.timeZones}
        busy={useNavigation().state !== "idle"}
      />
    </>
  );
}
