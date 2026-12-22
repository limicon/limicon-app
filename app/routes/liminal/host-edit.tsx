import { data, Link, redirect } from "react-router";

import { EndSeries } from "~/components/end-series";
import { LiminalEventForm } from "~/components/liminal-event-form";
import { servicesContext, type RequestServices } from "~/context";
import { fullTimeRange } from "~/lib/format-time";
import { saveLiminalEvent } from "~/lib/liminal-actions.server";
import { canEditLiminalEvent, requireLiminalAccount } from "~/lib/liminal.server";
import { sessionEditor } from "~/lib/session-actions.server";
import { isLimiconSession, sessionHasEnded, sessionToFormInput } from "~/lib/session-form";
import { getEditableSession, isOpenSeries, laterSeriesDates, listOtherDates, mayEndSeries } from "~/lib/sessions.server";
import { timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/host-edit";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Edit ${loaderData?.title ?? "event"} · Liminal Calendar` }];
}

/**
 * Its hosts and co-hosts edit an event, and Limicon admins any of them (LIM-16). Once an event on
 * the calendar has ended, only Limicon admins can change it, as on Limicon.
 */
async function requireEditor(context: Route.LoaderArgs["context"], request: Request, sessionId: string) {
  const services = context.get(servicesContext);
  const access = await requireLiminalAccount(services, request);
  if (!(await canEditLiminalEvent(services.db(), sessionId, access))) throw data("Event not found", { status: 404 });
  return { services, ended: !access.canEditAny && (await hasEnded(services, sessionId)) };
}

async function hasEnded(services: RequestServices, sessionId: string) {
  const session = await getEditableSession(services.db(), sessionId, { userId: services.viewer!.userId, isAdmin: true });
  return session !== null && sessionHasEnded(session);
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const { services, ended } = await requireEditor(context, request, params.sessionId);
  if (ended) throw redirect(`/liminal/events/${params.sessionId}`);
  const db = services.db();
  const editor = await sessionEditor(services);
  const [session, otherDates, openEnded, later, canEndSeries] = await Promise.all([
    getEditableSession(db, params.sessionId, { userId: services.viewer!.userId, isAdmin: true }),
    listOtherDates(db, params.sessionId, false),
    isOpenSeries(db, params.sessionId),
    laterSeriesDates(db, params.sessionId, editor),
    mayEndSeries(db, params.sessionId, editor),
  ]);
  if (!session) throw data("Event not found", { status: 404 });
  const query = new URL(request.url).searchParams;
  return {
    id: session.id,
    title: session.title,
    input: sessionToFormInput(session),
    laterDates: later.length,
    onLimicon: isLimiconSession(session.sessionTypes),
    hostId: session.hostId ?? services.viewer!.userId,
    otherDates,
    openEnded,
    canEndSeries,
    timeZones: timeZoneNames(),
    saved: query.has("saved"),
    added: query.has("added"),
    repeats: Number(query.get("repeats") ?? 0),
    changedLater: Number(query.get("later") ?? 0),
    warning: query.get("warning"),
    ended: query.get("ended"),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, ended } = await requireEditor(context, request, params.sessionId);
  if (ended) throw data("This event has ended, so it can't be changed.", { status: 403 });
  return saveLiminalEvent(request, services, params.sessionId);
}

export default function LiminalHostEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { id, input, hostId, otherDates, openEnded, canEndSeries, timeZones, saved, added, repeats, changedLater, warning, ended, laterDates, onLimicon } = loaderData;
  const initial = actionData?.input ?? input;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <p>
        <Link to="/liminal/host" className="underline">
          ← My events
        </Link>
      </p>
      <h1 className="mt-4 text-3xl font-semibold">Edit event</h1>
      {onLimicon && (
        <p className="mt-2">
          This event began at Limicon. Changes here also show on Limicon's schedule, so it stays up to date for the next Limicon.
        </p>
      )}
      {saved && (
        <p role="status" className="mt-4 rounded-lg border border-[#9CCFBF] bg-[#E6F5EF] p-3 text-[#0F4A3C]">
          {added
            ? `Published${repeats ? `, with ${repeats} more date${repeats === 1 ? "" : "s"}` : ""}.`
            : `Saved${changedLater ? `, with ${changedLater} later date${changedLater === 1 ? "" : "s"}` : ""}.`}{" "}
          <Link to={`/liminal/events/${id}`} className="font-semibold underline">
            See it on the calendar
          </Link>
        </p>
      )}
      {warning && (
        <p role="status" className="mt-2">
          {warning}
        </p>
      )}
      {ended && (
        <p role="status" className="mt-4">
          Ended the series: removed {ended} later date{ended === "1" ? "" : "s"}.
        </p>
      )}
      {(otherDates.length > 0 || openEnded) && (
        <section aria-labelledby="other-dates" className="mt-6">
          <h2 id="other-dates" className="text-xl font-semibold">
            Other dates
          </h2>
          <p className="text-sm">
            Changes apply to this date, and to later dates if you tick the box below the form.
            {openEnded && " This series has no end date: new dates are added as time goes on, copying the latest one."}
          </p>
          <ul className="mt-2 grid gap-1">
            {otherDates.slice(0, 12).map((date) => (
              <li key={date.id}>
                <Link to={`/liminal/host/${date.id}`} className="underline">
                  {date.startsAt && date.endsAt ? fullTimeRange(date.startsAt, date.endsAt, date.timeZone) : "No date yet"}
                </Link>
              </li>
            ))}
          </ul>
          {canEndSeries && (
            <div className="mt-3">
              <EndSeries defaultDate={input.date} openEnded={openEnded} />
            </div>
          )}
        </section>
      )}
      <LiminalEventForm key={id} initial={initial} errors={actionData?.errors ?? {}} timeZones={timeZones} hostId={hostId} laterDates={laterDates} />
    </main>
  );
}
