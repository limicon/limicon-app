import { servicesContext } from "~/context";
import { checkSuggestion } from "~/lib/co-creation";
import { addSuggestion } from "~/lib/co-creation.server";
import type { Route } from "./+types/co-creation";

/** Saves what the signed-in member wrote in the dashboard's Co-Creation Meeting Input pop-up. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const checked = checkSuggestion(await request.formData());
  if (!checked.ok) return checked;
  const { edition } = await services.membership();
  if (!edition) return { ok: false as const, problem: "There's no Limicon to send this to yet." };
  await addSuggestion(services.db(), { editionId: edition.id, userId: services.viewer!.userId, body: checked.body });
  return { ok: true as const };
}
