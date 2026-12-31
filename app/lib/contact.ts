import type { AddedAnswer } from "./form-builder";
import { normalizeEmail } from "./validation";

/** Where the footer's Contact us form sends, and who it comes from: Postmark has limicon.org verified. */
export const TEAM_EMAIL = "team@limicon.org";

/**
 * The Subject dropdown's choices. Each becomes the email's subject line, "Contact Form: <label>",
 * so the team can sort and filter them in Gmail.
 */
export const CONTACT_SUBJECTS = [
  { value: "general", label: "General Questions" },
  { value: "tech", label: "Tech Questions" },
  { value: "tickets", label: "Registration & Tickets" },
  { value: "hosting", label: "Hosting a Session" },
  { value: "accessibility", label: "Accessibility" },
  { value: "involved", label: "Getting Involved" },
  { value: "feedback", label: "Suggestions & Feedback" },
  { value: "press", label: "Press & Partnerships" },
  { value: "concern", label: "A Concern or Tension" },
] as const;

export type ContactSubject = (typeof CONTACT_SUBJECTS)[number]["value"];

/** The choice that asks a member whether they'd rather submit an Incident Report. */
export const CONCERN_SUBJECT: ContactSubject = "concern";

/** The `intent` that only asks whether an email address is a member's, before the letter is written. */
export const CHECK_MEMBER = "check-member";

/** Sent once the sender has answered that question, so it's asked only once a letter. */
export const INCIDENT_ASKED_FIELD = "incident_asked";

export const CONTACT_LIMITS = { name: 100, message: 5000 } as const;

/**
 * Hidden from people, so only bots fill it in. A filled one is answered as if sent, and nothing
 * goes out.
 */
export const HONEYPOT_FIELD = "website";

export type ContactMessage = { name: string; email: string; subject: ContactSubject; message: string };
export type ContactErrors = Partial<Record<keyof ContactMessage, string>>;

/** The letter with the answers to questions admins added at its end, as the team reads it. */
export function withAnswers(message: string, answers: readonly AddedAnswer[]): string {
  return [message, ...answers.map(({ question, answer }) => `${question}\n${Array.isArray(answer) ? answer.join(", ") : answer}`)].join("\n\n");
}

export function subjectLabel(subject: ContactSubject): string {
  return CONTACT_SUBJECTS.find((s) => s.value === subject)!.label;
}

/** Reads and checks the form; every field is required. */
export function parseContact(form: FormData): { ok: true; value: ContactMessage } | { ok: false; errors: ContactErrors } {
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  // A name lands in the Reply-To header, so it keeps to one line.
  const name = text("name").replace(/\s+/g, " ");
  const rawEmail = text("email");
  const email = normalizeEmail(rawEmail);
  const subject = CONTACT_SUBJECTS.find((s) => s.value === text("subject"))?.value;
  const message = text("message");

  const errors: ContactErrors = {};
  if (!name) errors.name = "Enter your name.";
  else if (name.length > CONTACT_LIMITS.name) errors.name = `Keep your name under ${CONTACT_LIMITS.name} characters.`;
  if (!rawEmail) errors.email = "Enter your email address.";
  else if (!email) errors.email = "Enter an email address such as name@example.com.";
  if (!subject) errors.subject = "Choose a subject.";
  if (!message) errors.message = "Enter your message.";
  else if (message.length > CONTACT_LIMITS.message) errors.message = `Keep your message under ${CONTACT_LIMITS.message} characters.`;

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { name, email: email!, subject: subject!, message } };
}

/**
 * The email the team gets. It comes from team@ to team@, and Reply in Gmail goes to the sender.
 * `inbox` links it to its thread in the console's team inbox.
 * `signedInAs` is the account's email when the sender was signed in, which may differ from the
 * address they typed.
 */
export function contactEmail(message: ContactMessage, signedInAs: string | null, inbox?: { url: string; replyAddress: string | null }) {
  // Quotes and backslashes would end the quoted display name early.
  const displayName = message.name.replace(/["\\]/g, "");
  const lines = [
    `Name: ${message.name}`,
    `Email: ${message.email}`,
    ...(signedInAs && signedInAs !== message.email ? [`Signed in as: ${signedInAs}`] : []),
    `Subject: ${subjectLabel(message.subject)}`,
    "",
    message.message,
    "",
    "—",
    "Sent from the Contact us form on the Limicon website. Reply to answer them.",
    ...(inbox ? [`Open it in the admin console's inbox: ${inbox.url}`] : []),
  ];
  return {
    From: `Limicon Contact Form <${TEAM_EMAIL}>`,
    To: TEAM_EMAIL,
    // With the inbox's reply address too, a reply from Gmail and the sender's answer to it land in
    // the console's inbox as well.
    ReplyTo: `"${displayName}" <${message.email}>${inbox?.replyAddress ? `, ${inbox.replyAddress}` : ""}`,
    Subject: `Contact Form: ${subjectLabel(message.subject)}`,
    TextBody: lines.join("\n"),
  };
}
