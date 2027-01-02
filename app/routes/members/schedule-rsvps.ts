import { data } from "react-router";

import { servicesContext } from "~/context";
import { setAttendance } from "~/lib/attendance.server";
import { listAttendeeEmails, listAttendees } from "~/lib/rsvps.server";
import type { Route } from "./+types/schedule-rsvps";

/**
 * Who RSVPed to a session and who came, for its hosts and co-hosts and for admins: names, or with
 * `?emails=1`, for its hosts only, the addresses for Email RSVPs. Emails load only when a host
 * asks to write to people. `viewerId` lets the list leave out the viewer's own checkbox.
 */
export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const args = { sessionId: params.sessionId, userId: services.viewer!.userId };
  const wantsEmails = new URL(request.url).searchParams.get("emails") === "1";
  const body = wantsEmails
    ? { emails: await listAttendeeEmails(services.db(), args) }
    : { attendees: await listAttendees(services.db(), { ...args, isAdmin: (await services.privileges()).has("admin") }), viewerId: args.userId };
  if (Object.values(body)[0] === null) throw data("Session not found", { status: 404 });
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}

/** A host or an admin ticks someone off as having come (`attended=1`), or unticks them. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const ok = await setAttendance(services.db(), {
    sessionId: params.sessionId,
    markerId: services.viewer!.userId,
    isAdmin: (await services.privileges()).has("admin"),
    profileId: String(form.get("profileId") ?? ""),
    attended: form.get("attended") === "1",
  });
  if (!ok) throw data("That person can't be marked for this session.", { status: 400 });
  return Response.json({ ok: true });
}
