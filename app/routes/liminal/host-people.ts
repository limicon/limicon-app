import { data } from "react-router";

import { servicesContext } from "~/context";
import { findLiminalPeople, requireLiminalAccount } from "~/lib/liminal.server";
import type { Route } from "./+types/host-people";

/** Accounts to add as co-hosts or to manage, for Liminal hosts and managers. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const access = await requireLiminalAccount(services, request);
  if (!access.canHost && !access.canManage) throw data("Not allowed", { status: 403 });
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const people = await findLiminalPeople(services.db(), query);
  return Response.json({ people }, { headers: { "Cache-Control": "no-store" } });
}
