import { data } from "react-router";

import { servicesContext } from "~/context";
import { listAttendeeEmails, listAttendees } from "~/lib/rsvps.server";
import type { Route } from "./+types/schedule-rsvps";

/**
 * Who RSVPed to a session, for its hosts and co-hosts only: names, or with `?emails=1` the
 * addresses for Email RSVPs. Emails load only when a host asks to write to people.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const args = { sessionId: params.sessionId, userId: services.viewer!.userId };
  const wantsEmails = new URL(request.url).searchParams.get("emails") === "1";
  const body = wantsEmails
    ? { emails: await listAttendeeEmails(services.db(), args) }
    : { attendees: await listAttendees(services.db(), args) };
  if (Object.values(body)[0] === null) throw data("Session not found", { status: 404 });
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
