import { redirect } from "react-router";

import { firstEmailTab } from "~/components/email-tabs";
import { servicesContext } from "~/context";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/emails";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "inbox", "email")];

/** The menu's Emails: opens the first of its tabs the viewer's role opens. */
export async function loader({ context }: Route.LoaderArgs) {
  const privileges = await context.get(servicesContext).privileges();
  throw redirect(firstEmailTab([...privileges]) ?? "/admin");
}
