import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { landingPath } from "~/lib/membership";
import { APP_SIGN_IN } from "~/lib/sign-in-return";
import type { Route } from "./+types/app";

/**
 * Where LIMICON on a phone's Home Screen starts (public/limicon.webmanifest): the console for anyone
 * with a role, which links to the Members area, and the Members area for members.
 */
export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  if (!services.viewer) throw redirect(APP_SIGN_IN);
  const { isAdmin, status } = await services.membership();
  throw redirect(isAdmin ? "/admin" : landingPath(status));
}
