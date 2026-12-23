import { data, type RouterContextProvider } from "react-router";

import { servicesContext } from "~/context";

/** The request's services and this year's edition, for console pages that need one to be set up. */
export async function currentEdition(context: Readonly<RouterContextProvider>) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("No Limicon edition is set up yet.", { status: 409 });
  return { services, edition };
}
