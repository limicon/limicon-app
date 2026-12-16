import { data, redirect } from "react-router";

import { servicesContext } from "~/context";
import { HONEYPOT_FIELD, TEAM_EMAIL, contactEmail, parseContact } from "~/lib/contact";
import type { Db } from "~/lib/db.server";
import { replyAddress } from "~/lib/inbox";
import { createContactThread } from "~/lib/inbox.server";
import { describeError } from "~/lib/log-error";
import { sendEmail } from "~/lib/postmark.server";
import type { Route } from "./+types/contact";

const NOT_SENT = `We couldn't send your message. Please email us at ${TEAM_EMAIL} instead.`;

/** limicon.org's old contact page: the home page, with the footer's contact pop-up open. */
export function loader() {
  throw redirect("/#contact");
}

/**
 * The footer's Contact us form: files the message in the admin console's team inbox and emails the
 * team at team@ with "Contact Form: <subject>" as its subject, replying to the sender. Anyone can
 * send, signed in or not. It counts as sent when either worked.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Not allowed." }, { status: 405 });
  const services = context.get(servicesContext);
  const form = await request.formData();

  const honeypot = form.get(HONEYPOT_FIELD);
  if (typeof honeypot === "string" && honeypot !== "") return { sent: true as const };

  const parsed = parseContact(form);
  if (!parsed.ok) return data({ errors: parsed.errors }, { status: 400 });
  const signedInAs = services.viewer?.email ?? null;

  let thread: { id: string; replyToken: string } | null = null;
  try {
    // A savepoint, so a failure here leaves the rest of the request's transaction usable.
    thread = await services.db().begin((tx) => createContactThread(tx as unknown as Db, parsed.value, signedInAs));
  } catch (error) {
    console.error({ message: "Contact form message not filed in the inbox", error: describeError(error) });
  }

  const token = services.settings.postmarkServerToken;
  let emailed = false;
  if (token) {
    const inbox = thread && {
      url: new URL(`/admin/inbox/${thread.id}`, services.settings.appUrl).toString(),
      replyAddress: services.settings.postmarkInboundAddress ? replyAddress(services.settings.postmarkInboundAddress, thread.replyToken) : null,
    };
    try {
      await sendEmail(token, "account-and-sessions", contactEmail(parsed.value, signedInAs, inbox ?? undefined), { track: false });
      emailed = true;
    } catch (error) {
      console.error({ message: "Contact form email failed", error: describeError(error) });
    }
  }
  if (!thread && !emailed) return data({ error: NOT_SENT }, { status: token ? 502 : 503 });
  return { sent: true as const };
}
