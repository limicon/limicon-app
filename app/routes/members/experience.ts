import { servicesContext } from "~/context";
import { isExperience } from "~/lib/experience";
import { setOwnExperience } from "~/lib/profiles.server";
import type { Route } from "./+types/experience";

/** Saves how the signed-in member experiences the Members area, from the slider. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const experience = (await request.formData()).get("experience");
  if (!isExperience(experience)) return Response.json({ ok: false }, { status: 400 });
  await setOwnExperience(services.db(), services.viewer!.userId, experience);
  return Response.json({ ok: true });
}
