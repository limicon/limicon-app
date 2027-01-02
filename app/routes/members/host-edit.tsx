import { data, Link, redirect } from "react-router";

import { EndSeries } from "~/components/end-series";
import { SessionEditor } from "~/components/session-editor";
import { servicesContext } from "~/context";
import { getMemberForm } from "~/lib/form-wording.server";
import { canStartRepeating, saveSessionForm, sessionEditor } from "~/lib/session-actions.server";
import { repeatsMade, sessionHasEnded, sessionToFormInput } from "~/lib/session-form";
import { fullTimeRange } from "~/lib/format-time";
import { getEditableSession, getTakeOffImpact, isOpenSeries, listOtherDates, mayEndSeries } from "~/lib/sessions.server";
import { timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/host-edit";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.title ?? "Session"} · Members · Limicon` }];
}

/**
 * The session, if the member hosts or co-hosts it or is an admin; otherwise not found. Once a
 * session on the calendar has ended, only the admin console can change it, so `ended` is true.
 */
async function editableSession(context: Route.LoaderArgs["context"], sessionId: string) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const session = await getEditableSession(services.db(), sessionId, await sessionEditor(services));
  if (!session) throw data("Session not found", { status: 404 });
  const ended = sessionHasEnded(session);
  return { services, session, edition, ended };
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const { session, edition, services, ended } = await editableSession(context, params.sessionId);
  if (ended) throw redirect(`/members/schedule/${session.id}`);
  const query = new URL(request.url).searchParams;
  return {
    ...(await getMemberForm(services.db(), "host-session")),
    id: session.id,
    title: session.title,
    published: session.published,
    hostId: session.hostId,
    input: sessionToFormInput(session),
    added: session.added,
    year: edition?.year ?? null,
    lastDay: edition?.lastDay ?? null,
    canRepeat: canStartRepeating(session),
    timeZones: timeZoneNames(),
    otherDates: await listOtherDates(services.db(), session.id, false),
    openEnded: await isOpenSeries(services.db(), session.id),
    canEndSeries: await mayEndSeries(services.db(), session.id, await sessionEditor(services)),
    takeOff: await getTakeOffImpact(services.db(), session.id),
    repeats: Number(query.get("repeats")) || 0,
    ended: query.has("ended") ? Number(query.get("ended")) || 0 : null,
    saved: query.get("saved"),
    warning: query.get("warning"),
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const { services, ended } = await editableSession(context, params.sessionId);
  if (ended) throw data("This session has ended, so it can't be changed.", { status: 403 });
  return saveSessionForm(request, services, params.sessionId);
}

export default function HostEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { published, saved, warning, otherDates, repeats, openEnded, ended } = loaderData;
  return (
    <>
      <p>
        <Link to="/members/host" className="underline">Back to your sessions</Link>
      </p>
      <div className="mt-4 mb-6 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-3xl font-semibold wrap-anywhere">{loaderData.title}</h1>
        <span className={`rounded-full px-3 py-0.5 text-sm font-semibold ${published ? "bg-[#CDEBE3] text-[#0F4A3C]" : "bg-[#F9DCBD] text-[#5A3612]"}`}>
          {published ? "On the calendar" : "Draft"}
        </span>
      </div>
      {saved && !actionData && (
        <div role="status" className="mb-6 rounded-lg border border-brand-8cc7d3 bg-brand-e6f5f6 p-4 text-brand-15383f">
          <p className="font-semibold">
            {saved === "published" ? "Saved, and on the calendar." : "Saved as a draft. Only you can see it."}
            {repeats > 0 && ` ${repeatsMade(repeats)}, listed below.`}
          </p>
          {warning && <p className="mt-1">{warning}</p>}
        </div>
      )}
      {ended !== null && (
        <div role="status" className="mb-6 rounded-lg border border-brand-8cc7d3 bg-brand-e6f5f6 p-4 text-brand-15383f">
          <p className="font-semibold">
            The series is ended. {ended === 0 ? "No later dates needed removing." : `We removed ${ended === 1 ? "1 later date" : `${ended} later dates`}.`}
          </p>
        </div>
      )}
      {(otherDates.length > 0 || openEnded) && (
        <section aria-labelledby="other-dates" className="mb-6 rounded-lg border border-brand-c9dadc bg-white p-4 dark:border-brand-24363b dark:bg-brand-12201f">
          <h2 id="other-dates" className="font-semibold">Other dates of this session</h2>
          <p className="text-sm">
            Each date is its own session. Changes here apply to this date only.
            {openEnded && " This series has no end date: new dates are added as time goes on, copying the latest one."}
          </p>
          <ul className="mt-2 grid gap-1">
            {otherDates.map((date) => (
              <li key={date.id} className="flex flex-wrap gap-x-2">
                <Link to={`/members/host/${date.id}`} className="underline">
                  {date.startsAt ? fullTimeRange(date.startsAt, date.endsAt!, date.timeZone) : "No date yet"}
                </Link>
                <span className="text-sm">{date.published ? "On the calendar" : "Draft"}</span>
              </li>
            ))}
          </ul>
          {loaderData.canEndSeries && <EndSeries defaultDate={loaderData.input.date} openEnded={openEnded} />}
        </section>
      )}
      <SessionEditor
        key={loaderData.id + String(published)}
        sessionId={loaderData.id}
        initial={actionData?.input ?? loaderData.input}
        errors={actionData?.errors}
        status={published ? "published" : "draft"}
        year={loaderData.year}
        timeZones={loaderData.timeZones}
        hostId={loaderData.hostId}
        lastDay={loaderData.lastDay}
        canRepeat={loaderData.canRepeat}
        takeOff={loaderData.takeOff}
        deleteBy="host"
        wording={loaderData.wording}
        additions={loaderData.additions}
        addedErrors={actionData?.addedErrors}
        added={loaderData.added}
      />
    </>
  );
}
