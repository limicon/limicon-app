import { TOUR_STOPS } from "~/components/welcome-tour";
import { servicesContext } from "~/context";
import { finishTour, saveTourStop } from "~/lib/welcome.server";
import type { Route } from "./+types/tour";

/** Saves where the signed-in member is in their welcome tour, or that it's over. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) return Response.json({ ok: false }, { status: 409 });
  const userId = services.viewer!.userId;
  const form = await request.formData();
  const stop = Number(form.get("stop"));
  if (form.get("intent") === "tour-end") {
    await finishTour(services.db(), userId, edition.id);
  } else if (form.get("intent") === "tour-stop" && Number.isInteger(stop) && stop >= 0 && stop < TOUR_STOPS.length) {
    await saveTourStop(services.db(), userId, edition.id, stop);
  } else {
    return Response.json({ ok: false }, { status: 400 });
  }
  return Response.json({ ok: true });
}
