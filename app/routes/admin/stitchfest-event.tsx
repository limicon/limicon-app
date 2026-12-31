import { data, Form, Link, redirect, useNavigation } from "react-router";

import { card, FieldError, inputClass, Notice, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { RichTextEditor } from "~/components/rich-text-editor";
import { servicesContext } from "~/context";
import { readRichText } from "~/lib/rich-text";
import { checkStitchfestTimes, STITCHFEST_APPLICATIONS_PATH, STITCHFEST_EVENT_PATH, STITCHFEST_PATH, type StitchfestInput } from "~/lib/stitchfest";
import { getStitchfestEvent, saveStitchfestEvent } from "~/lib/stitchfest.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { instantToZoned, timeZoneNames } from "~/lib/zoned-time";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/stitchfest-event";

/** Needs the `settings` privilege, like Forms. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Edit Stitchfest · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const { edition } = await services.membership();
  if (!edition) return { event: null, timeZones: [], saved: false };
  const [{ startsAt, endsAt, timeZone, description }, viewer] = await Promise.all([
    getStitchfestEvent(db, edition.id),
    getViewerZone(db, services.viewer!.userId, request.headers.get("Cookie")),
  ]);
  // A new event starts in the admin's own zone.
  const zone = timeZone ?? viewer.zone;
  const start = startsAt ? instantToZoned(startsAt, zone) : { date: "", time: "" };
  const input: StitchfestInput = { date: start.date, startTime: start.time, endTime: endsAt ? instantToZoned(endsAt, zone).time : "", timeZone: zone };
  const names = timeZoneNames();
  return {
    event: { input, description },
    // A browser can name a zone by an older name the list leaves out.
    timeZones: names.includes(zone) ? names : [zone, ...names],
    saved: new URL(request.url).searchParams.has("saved"),
  };
}

export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("There's no current Limicon.", { status: 404 });
  const form = await request.formData();
  const times = checkStitchfestTimes(form);
  const description = readRichText(form.get("description"));
  if (!times.ok) return data({ input: times.input, description, errors: times.errors }, { status: 400 });
  await saveStitchfestEvent(services.db(), edition.id, { ...times.value, description }, services.viewer!.userId);
  throw redirect(`${STITCHFEST_EVENT_PATH}?saved=1`);
}

/** When Stitchfest is and what it is, as the members' Stitchfest page shows it. */
export default function AdminStitchfestEvent({ loaderData, actionData }: Route.ComponentProps) {
  const { event, timeZones, saved } = loaderData;
  const busy = useNavigation().state !== "idle";
  const input = actionData?.input ?? event?.input;
  const errors: Partial<Record<keyof StitchfestInput, string>> = actionData?.errors ?? {};
  const field = (name: keyof StitchfestInput) => ({
    id: name,
    name,
    defaultValue: input?.[name],
    className: `${inputClass} mt-1`,
    ...(errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {}),
  });
  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title="Edit Stitchfest">
            <p>
              The date, time and description at the top of the members' Stitchfest page. The questions members answer to
              apply are in the <Link to="/admin/forms/stitchfest" className="underline">Stitchfest Application form</Link>.
            </p>
          </PageHeading>
        </div>
        <div className="mb-6 flex flex-wrap gap-2">
          <Link to={STITCHFEST_PATH} className={`${secondaryButton} py-2`}>View the page</Link>
          <Link to={STITCHFEST_APPLICATIONS_PATH} className={`${secondaryButton} py-2`}>Applications</Link>
        </div>
      </div>
      {saved && !actionData && <Notice>Stitchfest saved. Members see the changes now.</Notice>}
      {!event || !input ? (
        <p>There's no current Limicon. Make one live under Limicon Events first.</p>
      ) : (
        <Form method="post" noValidate className={`${card} grid gap-6`}>
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="mb-1 font-medium">When</legend>
            <div>
              <label htmlFor="date" className="block text-sm">Date</label>
              <input type="date" {...field("date")} />
              <FieldError id="date-error" message={errors.date} />
            </div>
            <div>
              <label htmlFor="startTime" className="block text-sm">Starts</label>
              <input type="time" {...field("startTime")} />
              <FieldError id="startTime-error" message={errors.startTime} />
            </div>
            <div>
              <label htmlFor="endTime" className="block text-sm">Ends (optional)</label>
              <input type="time" {...field("endTime")} />
              <FieldError id="endTime-error" message={errors.endTime} />
            </div>
            <div>
              <label htmlFor="timeZone" className="block text-sm">Time zone</label>
              <select {...field("timeZone")}>
                {timeZones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
              </select>
              <FieldError id="timeZone-error" message={errors.timeZone} />
            </div>
            <p className="text-sm opacity-80 sm:col-span-2 lg:col-span-4">
              Members see these times in their own time zone. Leave the date and times blank until they're set.
            </p>
          </fieldset>
          <div>
            <p className="font-medium">Description</p>
            <div className="mt-2">
              <RichTextEditor name="description" initial={actionData ? actionData.description : event.description} label="About Stitchfest" />
            </div>
          </div>
          <div className="flex flex-wrap gap-3 border-t border-brand-e2e8e9 pt-4 dark:border-brand-24363b">
            <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save"}</button>
            <Link to="/admin/forms" className={`${secondaryButton} py-2`}>Cancel</Link>
          </div>
        </Form>
      )}
    </>
  );
}
