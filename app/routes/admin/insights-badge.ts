import { servicesContext } from "~/context";
import { countInsightsAttention, getShownBadges } from "~/lib/admin-badges.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/insights-badge";

export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("insights")];

/** Saving something elsewhere in the console changes nothing here, so it isn't counted again. */
export function shouldRevalidate() {
  return false;
}

/** The number for the menu's Insights badge, which the console's layout asks for once a page shows. */
export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [{ edition }, privileges] = await Promise.all([services.membership(), services.privileges()]);
  const db = services.db();
  const shown = await getShownBadges(db, { id: services.viewer!.userId, privileges });
  return { count: edition && shown.has("insights") ? await countInsightsAttention(db, edition.id) : 0 };
}
