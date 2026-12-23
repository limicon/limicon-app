import { data, type RouterContextProvider } from "react-router";

import { servicesContext } from "~/context";
import { getLimiconEvent } from "~/lib/limicon-events.server";

/** The request's services and this year's edition, for console pages that need one to be set up. */
export async function currentEdition(context: Readonly<RouterContextProvider>) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });
  return { services, edition };
}

/**
 * The event a page under Limicon Events is about: the one for the year in its address, or without a
 * year the current one. `path` is what its tabs' addresses start with.
 */
export async function editionFor(context: Readonly<RouterContextProvider>, year: string | undefined) {
  if (year === undefined) {
    const { services, edition } = await currentEdition(context);
    return { services, edition: (await getLimiconEvent(services.db(), edition.year))!, path: "/admin/limicon" };
  }
  const services = context.get(servicesContext);
  const edition = /^\d{4}$/.test(year) ? await getLimiconEvent(services.db(), Number(year)) : null;
  if (!edition) throw data("There's no Limicon event for that year.", { status: 404 });
  return { services, edition, path: `/admin/limicon/${year}` };
}
