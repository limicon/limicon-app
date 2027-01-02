import { Link } from "react-router";

import { HostGuidelinesText } from "~/components/host-guidelines-text";
import { servicesContext } from "~/context";
import { getEditedText } from "~/lib/site-documents.server";
import type { Route } from "./+types/host-guidelines";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Host guidelines · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  return { year: edition?.year ?? null, guidelines: await getEditedText(services.db(), "host-guidelines") };
}

export default function HostGuidelinesPage({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <p>
        <Link to="/members/host" className="underline">
          Back to Host a session
        </Link>
      </p>
      <h1 className="mt-4 mb-6 text-3xl font-semibold">Host guidelines</h1>
      <HostGuidelinesText edited={loaderData.guidelines} year={loaderData.year} />
    </>
  );
}
