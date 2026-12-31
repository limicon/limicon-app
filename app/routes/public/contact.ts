import { data, redirect } from "react-router";

import { servicesContext } from "~/context";
import { CHECK_MEMBER, CONCERN_SUBJECT, HONEYPOT_FIELD, INCIDENT_ASKED_FIELD, TEAM_EMAIL, contactEmail, parseContact, withAnswers } from "~/lib/contact";
import type { Db } from "~/lib/db.server";
import { readAddedAnswers } from "~/lib/form-builder";
import { getMemberForm } from "~/lib/form-wording.server";
import { replyAddress } from "~/lib/inbox";
import { createContactThread } from "~/lib/inbox.server";
import { describeError } from "~/lib/log-error";
import { isMemberEmail } from "~/lib/membership.server";
import { sendEmail } from "~/lib/postmark.server";
import { normalizeEmail } from "~/lib/validation";
import type { Route } from "./+types/contact";

const NOT_SENT = `We couldn't send your message. Please email us at ${TEAM_EMAIL} instead.`;

/** limicon.org's old contact page: the home page, with the footer's contact pop-up open. */
export function loader() {
  throw redirect("/#contact");
}

/** Whether the letter's sender could submit an Incident Report: a current member, while the form is shown. */
async function couldReport(db: Db, email: string): Promise<boolean> {
  try {
    // A savepoint, so a failure here leaves the letter still sendable.
    return await db.begin(async (tx) => {
      const sql = tx as unknown as Db;
      return (await isMemberEmail(sql, email)) && (await getMemberForm(sql, "incident")).shown;
    });
  } catch (error) {
    console.error({ message: "Contact form couldn't check for a member", error: describeError(error) });
    return false;
  }
}

/**
 * The footer's Contact us form: files the message in the admin console's team inbox and emails the
 * team at team@ with "Contact Form: <subject>" as its subject, replying to the sender. Anyone can
 * send, signed in or not. It counts as sent when either worked. A member writing about a tension is
 * first asked whether they'd rather submit an Incident Report: the page checks as soon as they pick
 * that subject (`CHECK_MEMBER`), and Send checks again, sending nothing until they answer.
 */
export async function action({ request, context }: Route.ActionArgs) {
  if (request.method !== "POST") return data({ error: "Not allowed." }, { status: 405 });
  const services = context.get(servicesContext);
  const form = await request.formData();

  const honeypot = form.get(HONEYPOT_FIELD);
  if (typeof honeypot === "string" && honeypot !== "") return { sent: true as const };

  if (form.get("intent") === CHECK_MEMBER) {
    const email = normalizeEmail(String(form.get("email") ?? ""));
    return { askIncident: email !== null && (await couldReport(services.db(), email)) };
  }

  const parsed = parseContact(form);
  const { additions } = await getMemberForm(services.db(), "contact");
  const added = readAddedAnswers("contact", additions, form);
  if (!parsed.ok || Object.keys(added.errors).length) return data({ errors: { ...(parsed.ok ? {} : parsed.errors), ...added.errors } }, { status: 400 });
  const letter = { ...parsed.value, message: withAnswers(parsed.value.message, added.answers) };
  if (parsed.value.subject === CONCERN_SUBJECT && !form.has(INCIDENT_ASKED_FIELD) && (await couldReport(services.db(), parsed.value.email))) {
    return { askIncident: true };
  }
  const signedInAs = services.viewer?.email ?? null;

  let thread: { id: string; replyToken: string } | null = null;
  try {
    // A savepoint, so a failure here leaves the rest of the request's transaction usable.
    thread = await services.db().begin((tx) => createContactThread(tx as unknown as Db, letter, signedInAs));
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
      await sendEmail(token, "account-and-sessions", contactEmail(letter, signedInAs, inbox ?? undefined), { track: false });
      emailed = true;
    } catch (error) {
      console.error({ message: "Contact form email failed", error: describeError(error) });
    }
  }
  if (!thread && !emailed) return data({ error: NOT_SENT }, { status: token ? 502 : 503 });
  return { sent: true as const };
}
