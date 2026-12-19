import { servicesContext } from "~/context";
import { clashesWith } from "~/lib/admin-events";
import { listCommitments } from "~/lib/admin-events.server";
import { isValidTimeZone, zonedToInstant } from "~/lib/zoned-time";
import { parseDate } from "~/lib/calendar";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/schedule-busy";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

/** What the viewer is already booked for at the time an event's form has, so it can say so before they save. Only ever the viewer's. */
export async function loader({ context, request }: Route.LoaderArgs): Promise<{ clashes: string[] }> {
  const services = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  const [date, time, zone, minutes] = [parseDate(query.get("date")), query.get("time") ?? "", query.get("zone") ?? "", Number(query.get("minutes"))];
  if (!date || !/^\d\d:\d\d$/.test(time) || !isValidTimeZone(zone) || !(minutes > 0 && minutes <= 1440)) return { clashes: [] };
  const startsAt = zonedToInstant(date, time, zone);
  if (!(startsAt instanceof Date)) return { clashes: [] };
  const entry = { key: query.get("key") ?? "", startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000) };
  const booked = await listCommitments(services.db(), services.viewer!.userId, { from: entry.startsAt, to: entry.endsAt }, true);
  return { clashes: clashesWith(entry, booked) };
}
