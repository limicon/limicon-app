import { PageHeading } from "~/components/admin-ui";
import { CURRENT_LINKS, OverviewSections } from "~/components/overview-sections";
import { servicesContext } from "~/context";
import { getOverviewPage } from "~/lib/admin.server";
import { overviewAction } from "~/lib/overview-action.server";
import type { Route } from "./+types/overview";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Overview · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) return { year: null, overview: null, purchases: 0, canSeeOrders: false, layouts: null };
  return { year: edition.year, ...(await getOverviewPage(services.db(), edition.id, await services.privileges())) };
}

export async function action({ context, request }: Route.ActionArgs) {
  return overviewAction(context.get(servicesContext), request);
}

/** The console's front page: how registration and hosting are going for the current edition. */
export default function AdminOverview({ loaderData }: Route.ComponentProps) {
  if (!loaderData.overview) {
    return (
      <PageHeading title="Overview">
        <p>No Limicon edition is set up yet.</p>
      </PageHeading>
    );
  }
  return (
    <>
      <PageHeading title="Overview">
        <p>How Limicon {loaderData.year} is going. Ticket numbers count this edition only.</p>
      </PageHeading>
      <OverviewSections page={loaderData} year={loaderData.year} links={CURRENT_LINKS} />
    </>
  );
}
