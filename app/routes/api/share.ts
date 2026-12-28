import { servicesContext } from "~/context";
import { getEventDetails } from "~/lib/event.server";
import { sharePreview } from "~/lib/share-preview";
import type { Route } from "./+types/share";

/** The card for a link to Limicon, for the Share pop-up. Open to everyone, like the home page whose tags say the same. */
export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  return sharePreview(edition ? await getEventDetails(services.db(), edition.id) : null);
}
