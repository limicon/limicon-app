import { servicesContext } from "~/context";
import { findMyMatches } from "~/lib/member-matching.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/people-matches-data";

/**
 * The signed-in member's most and least alike members, for the Matches tab. The tab loads them
 * after it opens when nothing is saved for today yet, since matching takes a few seconds.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const sql = services.db();
  const userId = services.viewer!.userId;
  const { zone } = await getViewerZone(sql, userId, request.headers.get("Cookie"));
  return findMyMatches(sql, userId, {
    workersAiToken: services.settings.workersAiToken,
    anthropicApiKey: services.settings.anthropicApiKey,
  }, zone);
}
