import { servicesContext } from "~/context";
import { matchChanges } from "~/lib/member-matching.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/people-matches-changes";

/**
 * Whether the signed-in member's top or bottom matches differ from the ones My matches last showed
 * them. The dashboard loads it after it opens, since reading changed profiles can take a moment.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const sql = services.db();
  const userId = services.viewer!.userId;
  const { zone } = await getViewerZone(sql, userId, request.headers.get("Cookie"));
  return matchChanges(sql, userId, services.settings.workersAiToken, zone);
}
