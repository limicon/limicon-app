import { data } from "react-router";

import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { checkTemplate, checkTemplateName } from "~/lib/updates";
import { createTemplate, deleteTemplate, updateTemplate } from "~/lib/updates.server";
import type { Route } from "./+types/updates-templates";

/** `id` is the template the form should have open: the one saved or updated, or none once it's deleted. */
export type TemplateOutcome =
  | { ok: true; intent: "save" | "update"; id: string }
  | { ok: true; intent: "delete"; id: "" }
  | { ok: false; problem: string };

const GONE = "That template isn't there any more. Reload the page to see the current ones.";

/**
 * Saves the post being written as a new template, or over one, without posting it, or deletes a
 * template. Anyone who can post saves new ones and updates those they made. Admins update and
 * delete anyone's.
 */
export async function action({ request, context }: Route.ActionArgs): Promise<TemplateOutcome> {
  const services = context.get(servicesContext);
  const privileges = await services.privileges();
  if (!privileges.has("updates")) throw data("Your role can't post updates.", { status: 403 });
  const isAdmin = privileges.has("admin");
  const userId = services.viewer!.userId;
  const db = services.db();
  const form = await request.formData();
  const intent = form.get("intent");
  const id = form.get("id");

  if (intent === "delete") {
    if (!isAdmin) throw data("Only admins can delete templates.", { status: 403 });
    return isUuid(id) && (await deleteTemplate(db, id)) ? { ok: true, intent, id: "" } : { ok: false, problem: GONE };
  }

  const checked = checkTemplate(form);
  if (!checked.ok) return checked;
  const { title, body } = checked;
  switch (intent) {
    case "save": {
      const named = checkTemplateName(form.get("name"));
      if (!named.ok) return named;
      const saved = await createTemplate(db, { userId, name: named.name, title, body });
      return saved
        ? { ok: true, intent, id: saved }
        : { ok: false, problem: `There's already a template called “${named.name}”. Choose another title.` };
    }
    case "update": {
      if (isUuid(id) && (await updateTemplate(db, id, { userId, isAdmin, title, body }))) return { ok: true, intent, id };
      return { ok: false, problem: isAdmin ? GONE : "You can only update templates you made, and this one may have been deleted. Save it as a new template instead." };
    }
    default:
      throw data("Unknown action", { status: 400 });
  }
}
