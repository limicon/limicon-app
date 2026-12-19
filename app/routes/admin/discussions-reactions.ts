import { data } from "react-router";

import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { listReactors } from "~/lib/community.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/discussions-reactions";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

/** Who reacted to a post or comment in Discussions, and how, for the pop-up that lists them. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  const target = query.get("target");
  const id = query.get("id");
  if ((target !== "post" && target !== "comment") || !isUuid(id)) throw data("Not found", { status: 404 });
  const people = await listReactors(context.get(servicesContext).db(), `discussion-${target}`, id);
  return Response.json({ people }, { headers: { "Cache-Control": "no-store" } });
}
