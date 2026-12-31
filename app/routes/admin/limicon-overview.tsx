import { CURRENT_LINKS, OverviewSections, type OverviewLinks } from "~/components/overview-sections";
import { getOverviewPage } from "~/lib/admin.server";
import { editionFor } from "~/lib/current-edition.server";
import { overviewAction } from "~/lib/overview-action.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon-overview";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings", "orders")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Overview · Limicon Events · Admin · Limicon" }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const { services, edition } = await editionFor(context, params.year);
  const privileges = await services.privileges();
  const base = `/admin/limicon/${edition.year}`;
  const sessions = privileges.has("admin") ? `${base}/sessions` : undefined;
  // Users and Sessions list the current event's; another event's are in its own tabs.
  const links: OverviewLinks = edition.current
    ? CURRENT_LINKS
    : { holders: privileges.has("orders") || privileges.has("admin") ? `${base}/guests` : undefined, revenue: `${base}/revenue`, published: sessions, drafts: sessions };
  return { year: edition.year, links, page: await getOverviewPage(services.db(), edition.id, privileges) };
}

export async function action({ context, params, request }: Route.ActionArgs) {
  const { services } = await editionFor(context, params.year);
  return overviewAction(services, request);
}

/** An event's Overview: the console's front page, for this event. */
export default function LimiconOverview({ loaderData }: Route.ComponentProps) {
  return <OverviewSections page={loaderData.page} year={loaderData.year} links={loaderData.links} />;
}
