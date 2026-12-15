import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { joinSession } from "~/lib/attendance.server";
import type { Route } from "./+types/schedule-join";

/**
 * A session's Join link, which members get in place of the meeting's own address (calendar
 * invites included): it records that they came, then opens the meeting. Visitors sign in first
 * and come back here; anyone without a place goes to the session's page to RSVP.
 */
export async function loader({ context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  if (!services.viewer) throw redirect(`/sign-in?join=${encodeURIComponent(params.sessionId)}`);
  const { status, mustRegister, edition } = await services.membership();
  if (status !== "member") throw redirect("/members-only");
  if (mustRegister) throw redirect("/tickets");
  const link =
    edition && (await joinSession(services.db(), { sessionId: params.sessionId, userId: services.viewer.userId, editionId: edition.id }));
  throw redirect(link || `/members/schedule/${params.sessionId}`, { headers: { "Cache-Control": "no-store" } });
}
