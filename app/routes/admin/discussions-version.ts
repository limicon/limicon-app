import { servicesContext } from "~/context";
import { discussionsVersion } from "~/lib/discussions.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/discussions-version";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

/** What an open Discussions page asks every few seconds, to reload when something changed. */
export async function loader({ context }: Route.LoaderArgs) {
  return Response.json({ version: await discussionsVersion(context.get(servicesContext).db()) }, { headers: { "Cache-Control": "no-store" } });
}
