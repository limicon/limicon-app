import { data } from "react-router";

import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { checkTemplate, checkTemplateName } from "~/lib/campaigns";
import { createCampaignTemplate, deleteCampaignTemplate, updateCampaignTemplate } from "~/lib/campaigns.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/campaign-templates";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

/** `id` is the template the form should have open: the one saved or updated, or none once it's deleted. */
export type CampaignTemplateOutcome =
  | { ok: true; intent: "save" | "update"; id: string }
  | { ok: true; intent: "delete"; id: "" }
  | { ok: false; problem: string };

const GONE = "That template isn't there any more. Reload the page to see the current ones.";

/**
 * Saves the campaign being written as a new template, or over one, without sending it, or deletes
 * a template, as Updates templates work: anyone who can send campaigns saves new ones and updates
 * their own; admins update and delete anyone's.
 */
export async function action({ request, context }: Route.ActionArgs): Promise<CampaignTemplateOutcome> {
  const services = context.get(servicesContext);
  const isAdmin = (await services.privileges()).has("admin");
  const userId = services.viewer!.userId;
  const db = services.db();
  const form = await request.formData();
  const intent = form.get("intent");
  const id = form.get("id");

  if (intent === "delete") {
    if (!isAdmin) throw data("Only admins can delete templates.", { status: 403 });
    return isUuid(id) && (await deleteCampaignTemplate(db, id)) ? { ok: true, intent, id: "" } : { ok: false, problem: GONE };
  }
  const checked = checkTemplate(form);
  if (!checked.ok) return checked;
  const { subject, body } = checked;
  switch (intent) {
    case "save": {
      const named = checkTemplateName(form.get("name"));
      if (!named.ok) return named;
      const saved = await createCampaignTemplate(db, { userId, name: named.name, subject, body });
      return saved ? { ok: true, intent, id: saved } : { ok: false, problem: `There's already a template called “${named.name}”. Choose another title.` };
    }
    case "update":
      if (isUuid(id) && (await updateCampaignTemplate(db, id, { userId, isAdmin, subject, body }))) return { ok: true, intent, id };
      return { ok: false, problem: isAdmin ? GONE : "You can only update templates you made, and this one may have been deleted. Save it as a new template instead." };
    default:
      throw data("Unknown action", { status: 400 });
  }
}
