import { servicesContext } from "~/context";
import { findMyMatches } from "~/lib/member-matching.server";
import type { Route } from "./+types/people-matches";

/**
 * The signed-in member's most and least alike members, for View my matches on All members. It's
 * loaded when they open that section, since matching takes a few seconds.
 */
export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  return findMyMatches(services.db(), services.viewer!.userId, {
    workersAiToken: services.settings.workersAiToken,
    anthropicApiKey: services.settings.anthropicApiKey,
  });
}
