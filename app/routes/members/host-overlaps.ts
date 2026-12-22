import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { chosenWindow, overlapQuery, type OverlapAnswer } from "~/lib/session-overlap";
import { listOverlappingSessions } from "~/lib/sessions.server";
import type { Route } from "./+types/host-overlaps";

/**
 * The published sessions that overlap a time a host is choosing, for the Host a Session form's
 * pop-up. It says only what the Schedule already shows every member, and the Members area's
 * middleware limits it to members.
 */
export async function loader({ request, context }: Route.LoaderArgs): Promise<OverlapAnswer> {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const query = new URL(request.url).searchParams;
  const get = (name: string) => query.get(name) ?? "";
  const time = { date: get("date"), start: get("start"), lengthMinutes: get("length"), timeZone: get("zone") };
  const window = chosenWindow(time);
  const session = query.get("session");
  const sessions = edition && window
    ? await listOverlappingSessions(services.db(), edition.id, window, isUuid(session) ? session : null)
    : [];
  // Built afresh, since the router adds parameters of its own to the address.
  return { key: overlapQuery(time, session) ?? "", sessions };
}
