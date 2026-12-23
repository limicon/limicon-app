import { servicesContext } from "~/context";
import { readBrowserEvent } from "~/lib/analytics";
import type { Route } from "./+types/events";

const MAX_BYTES = 2048;
const answer = (status: number) => new Response(null, { status });

/**
 * Where pages report what was opened and used (docs/feature-analytics.md). Visitors may post too, so
 * it takes only this site's own requests, for events the catalogue lets a browser send. The server
 * says who it was and when.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.headers.get("Sec-Fetch-Site") !== "same-origin") return answer(403);
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BYTES) return answer(413);
  const body = await request.text();
  if (body.length > MAX_BYTES) return answer(413);
  const event = readBrowserEvent(body);
  if (!event) return answer(400);
  const services = context.get(servicesContext);
  // Visitors can't open the Members area, so a page there from one was made up.
  if (event.route?.startsWith("/members") && event.route !== "/members-only" && !services.viewer) return answer(400);
  services.track(event.name, event.props as never, event);
  return answer(204);
}
