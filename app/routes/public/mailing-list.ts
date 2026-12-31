import { data, redirect } from "react-router";

import { servicesContext } from "~/context";
import { mayAttempt, visitorIp } from "~/lib/attempt-limits.server";
import { HONEYPOT_FIELD } from "~/lib/contact";
import { NOT_HUMAN } from "~/lib/human-check";
import { passesHumanCheck } from "~/lib/human-check.server";
import { parseSignup } from "~/lib/mailing-list";
import { addContact } from "~/lib/mailing-list.server";
import type { Route } from "./+types/mailing-list";

/** Nothing to show here: the box is on the home page. */
export function loader() {
  throw redirect("/");
}

/**
 * The home page's Join the Mailing List box (PUB-3). Anyone can join. The answer is the same whether
 * or not the address was already on the list, so nobody can use it to look up who is.
 * The human check and an hourly limit keep bots from filling it.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Not allowed." }, { status: 405 });
  const form = await request.formData();
  const honeypot = form.get(HONEYPOT_FIELD);
  if (typeof honeypot === "string" && honeypot !== "") return { joined: true as const };

  const parsed = parseSignup(form);
  if (!parsed.ok) return data({ errors: parsed.errors }, { status: 400 });
  const services = context.get(servicesContext);
  if (!(await passesHumanCheck(services.settings, request, form, "mailing-list"))) return data({ error: NOT_HUMAN }, { status: 403 });
  if (!(await mayAttempt(services.db(), "mailing-list", { email: parsed.value.email, ip: visitorIp(request) }))) {
    return data({ error: "That's as many sign-ups as we can take from here for now. Please try again in an hour." }, { status: 429 });
  }
  await addContact(services.db(), parsed.value, "signup");
  return { joined: true as const };
}
