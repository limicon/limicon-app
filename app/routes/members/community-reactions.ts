import { data } from "react-router";

import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { listReactors } from "~/lib/community.server";
import { isReactionTarget } from "~/lib/reactions";
import type { Route } from "./+types/community-reactions";

/** Who reacted to a Community or Updates post or comment, and how, for the pop-up that lists them. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  const target = query.get("target");
  const id = query.get("id");
  if (!isReactionTarget(target) || !isUuid(id)) throw data("Not found", { status: 404 });
  const people = await listReactors(context.get(servicesContext).db(), target, id);
  return Response.json({ people }, { headers: { "Cache-Control": "no-store" } });
}
