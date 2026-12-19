import { servicesContext } from "~/context";
import { addDays, parseDate, viewRange } from "~/lib/calendar";
import { readOwnCalendar } from "~/lib/personal-calendar.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/schedule-mine";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

/** What's on the viewer's own Google calendar between two dates, for the Schedule page. Only ever the viewer's. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const config = services.settings.personalCalendar;
  const query = new URL(request.url).searchParams;
  const [first, last] = [parseDate(query.get("first")), parseDate(query.get("last"))];
  if (!config || !first || !last || last < first || last > addDays(first, 45)) return { ok: false as const, reason: "unreachable" as const };
  const viewer = services.viewer!.userId;
  const { zone } = await getViewerZone(services.db(), viewer, request.headers.get("Cookie"));
  return readOwnCalendar(services.db(), config, viewer, viewRange({ first, last }, zone));
}
