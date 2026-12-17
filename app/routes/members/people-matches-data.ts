import { servicesContext } from "~/context";
import { findMyMatches } from "~/lib/member-matching.server";
import type { Route } from "./+types/people-matches-data";

/**
 * The signed-in member's most and least alike members, for the Matches tab. The tab loads them
 * after it opens, since matching takes a few seconds.
 */
export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  return findMyMatches(services.db(), services.viewer!.userId, {
    workersAiToken: services.settings.workersAiToken,
    anthropicApiKey: services.settings.anthropicApiKey,
  });
}
