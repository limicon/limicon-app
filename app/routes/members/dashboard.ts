import { servicesContext } from "~/context";
import { saveWidgetOrder } from "~/lib/dashboard.server";
import type { Route } from "./+types/dashboard";

/** Saves the signed-in member's dashboard widgets, in order; the ones left out are hidden. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const widgets = (await request.formData()).getAll("widget").map(String);
  const saved = await saveWidgetOrder(services.db(), services.viewer!.userId, widgets);
  return Response.json({ ok: true, widgets: saved });
}
