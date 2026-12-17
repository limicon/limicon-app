import { data } from "react-router";

import { servicesContext } from "~/context";
import { resubscribe } from "~/lib/email-suppressions.server";
import { requireAdmin, requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/users-resubscribe";

/** Admins, and roles that send email, may start it again (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requireAdmin, requirePrivilege("admin", "email")];

/**
 * The Users page's red flag: starts emails again to a person Postmark stopped sending to, once the
 * admin confirms they have the person's permission. Answers which streams stay stopped.
 */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const email = form.get("email");
  if (typeof email !== "string" || !email.includes("@")) return data({ ok: false as const, problem: "That address isn't valid." }, { status: 400 });
  if (form.get("permission") !== "yes") return data({ ok: false as const, problem: "Resubscribe someone only with their permission." }, { status: 400 });
  const token = services.settings.postmarkServerToken;
  if (!token) return data({ ok: false as const, problem: "Postmark isn't set up here, so nothing can be resubscribed." }, { status: 503 });
  try {
    const { left } = await resubscribe(services.db(), token, email);
    return { ok: true as const, left };
  } catch {
    return data({ ok: false as const, problem: "Postmark didn't answer. Try again in a minute." }, { status: 502 });
  }
}
