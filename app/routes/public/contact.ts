import { data, redirect } from "react-router";

import { servicesContext } from "~/context";
import { HONEYPOT_FIELD, TEAM_EMAIL, contactEmail, parseContact } from "~/lib/contact";
import { describeError } from "~/lib/log-error";
import { sendEmail } from "~/lib/postmark.server";
import type { Route } from "./+types/contact";

const NOT_SENT = `We couldn't send your message. Please email us at ${TEAM_EMAIL} instead.`;

/** limicon.org's old contact page: the home page, with the footer's contact pop-up open. */
export function loader() {
  throw redirect("/#contact");
}

/**
 * The footer's Contact us form: emails the team at team@ with "Contact Form: <subject>" as its
 * subject, replying to the sender. Anyone can send, signed in or not.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Not allowed." }, { status: 405 });
  const services = context.get(servicesContext);
  const form = await request.formData();

  const honeypot = form.get(HONEYPOT_FIELD);
  if (typeof honeypot === "string" && honeypot !== "") return { sent: true as const };

  const parsed = parseContact(form);
  if (!parsed.ok) return data({ errors: parsed.errors }, { status: 400 });

  const token = services.settings.postmarkServerToken;
  if (!token) return data({ error: NOT_SENT }, { status: 503 });
  try {
    await sendEmail(token, "account-and-sessions", contactEmail(parsed.value, services.viewer?.email ?? null), { track: false });
  } catch (error) {
    console.error({ message: "Contact form email failed", error: describeError(error) });
    return data({ error: NOT_SENT }, { status: 502 });
  }
  return { sent: true as const };
}
