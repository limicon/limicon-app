/**
 * Campaigns: one email to a group of people, such as the newsletter, written in the admin console
 * (docs/feature-admin-console.md → Emails). Every campaign ends with an unsubscribe note and
 * button, and goes through Postmark's Newsletters stream, which handles the unsubscribing and
 * tells the app.
 */
import { emailHtml, escapeHtml } from "./email-html";
import { fillDoc, fillText } from "./email-fields";
import { TEAM_EMAIL } from "./contact";
import type { PostmarkEmail } from "./postmark.server";
import { readRichText, richTextToPlain, type RichDoc } from "./rich-text";

export const SUBJECT_MAX = 200;
export const TEMPLATE_NAME_MAX = 80;

/** The groups a campaign can go to. Deactivated accounts and unsubscribed addresses are left out of each. */
export const AUDIENCES = [
  { key: "ticket_holders", label: "Ticket holders", because: "you have a ticket to {event}" },
  { key: "hosts", label: "Session hosts", because: "you're hosting a session at {event}" },
  { key: "past_attendees", label: "Past attendees without a ticket this year", because: "you came to an earlier Limicon" },
  { key: "members", label: "Everyone with an account", because: "you have a Limicon account" },
  { key: "mailing_list", label: "Mailing list", because: "you joined Limicon's mailing list" },
  { key: "team", label: "Organizing Team (admins and roles)", because: "you're on the Limicon Organizing Team" },
] as const;

export type Audience = (typeof AUDIENCES)[number]["key"];

export function isAudience(value: unknown): value is Audience {
  return AUDIENCES.some((a) => a.key === value);
}

/** A group's name, with the event's year for those tied to this Limicon. */
export function audienceLabel(audience: Audience, year: number | null): string {
  const { label } = AUDIENCES.find((a) => a.key === audience)!;
  return (audience === "ticket_holders" || audience === "hosts") && year ? `${label}, Limicon ${year}` : label;
}

/** The fields a campaign can use, filled in for each person. */
export const CAMPAIGN_FIELDS = [{ name: "first name", help: "Their first name, or “there” when we don't have one" }];

export type Recipient = { email: string; profileId: string | null; firstName: string | null };

/** A campaign from its form, or what's wrong with it. */
export function checkCampaign(form: { get(name: string): unknown }):
  | { ok: true; value: { audience: Audience; subject: string; body: RichDoc } }
  | { ok: false; errors: { audience?: string; subject?: string; body?: string } } {
  const audience = form.get("audience");
  const subject = typeof form.get("subject") === "string" ? (form.get("subject") as string).replace(/\s+/g, " ").trim() : "";
  const body = readRichText(form.get("body"));
  const errors: { audience?: string; subject?: string; body?: string } = {};
  if (!isAudience(audience)) errors.audience = "Choose who the email goes to.";
  if (!subject) errors.subject = "Give the email a subject.";
  else if ([...subject].length > SUBJECT_MAX) errors.subject = `Keep the subject to ${SUBJECT_MAX} characters.`;
  if (!body || !richTextToPlain(body).trim()) errors.body = "Write the email first.";
  if (errors.audience || errors.subject || errors.body) return { ok: false, errors };
  return { ok: true, value: { audience: audience as Audience, subject, body: body! } };
}

/** A template's subject and body from the email being written, or what's wrong with them. */
export function checkTemplate(form: { get(name: string): unknown }): { ok: true; subject: string; body: RichDoc } | { ok: false; problem: string } {
  const subject = typeof form.get("subject") === "string" ? (form.get("subject") as string).trim() : "";
  const body = readRichText(form.get("body"));
  if ([...subject].length > SUBJECT_MAX) return { ok: false, problem: `Keep the subject to ${SUBJECT_MAX} characters.` };
  if (!body) return { ok: false, problem: "Write something in the email first." };
  return { ok: true, subject, body };
}

/** A template's name from its form, or what's wrong with it. */
export function checkTemplateName(value: unknown): { ok: true; name: string } | { ok: false; problem: string } {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) return { ok: false, problem: "Give the template a title." };
  if ([...name].length > TEMPLATE_NAME_MAX) return { ok: false, problem: `Keep the template's title to ${TEMPLATE_NAME_MAX} characters.` };
  return { ok: true, name };
}

/**
 * Postmark puts its unsubscribe address wherever this appears in a Newsletters email, in place of
 * the footer it would add itself, and stops sending that stream to whoever uses it.
 */
export const UNSUBSCRIBE_PLACEHOLDER = "{{{ pm:unsubscribe }}}";

/** Why the person is getting the email, for its footer. */
export function becauseLine(audience: Audience, year: number | null): string {
  const { because } = AUDIENCES.find((a) => a.key === audience)!;
  return `You're getting this email because ${because.replace("{event}", year ? `Limicon ${year}` : "Limicon")}.`;
}

/** The unsubscribe note and button every campaign ends with, as HTML. `href` is Postmark's placeholder, or `#` in a preview. */
export function unsubscribeFooterHtml(because: string, href = UNSUBSCRIBE_PLACEHOLDER): string {
  return (
    '<div style="margin-top:32px;padding-top:16px;border-top:1px solid #c9dadc;font-size:13px;color:#3a5359;text-align:center">' +
    `<p style="margin:0 0 12px">${escapeHtml(because)} If you'd rather not get emails like this from Limicon, you can unsubscribe.</p>` +
    `<a href="${href}" style="display:inline-block;padding:8px 18px;border-radius:999px;border:1px solid #15383f;color:#15383f;text-decoration:none;font-weight:bold">Unsubscribe</a>` +
    "</div>"
  );
}

export function unsubscribeFooterText(because: string, href = UNSUBSCRIBE_PLACEHOLDER): string {
  return `\n\n---\n${because} If you'd rather not get emails like this from Limicon, unsubscribe here: ${href}`;
}

/** What the email says to one person: their fields filled in, and the footer added. */
export function campaignContent(
  args: { subject: string; body: RichDoc; because: string; origin: string },
  firstName: string | null,
  unsubscribeHref = UNSUBSCRIBE_PLACEHOLDER,
): { subject: string; html: string; text: string } {
  const values = { "first name": firstName?.trim() || "there" };
  const doc = fillDoc(args.body, values);
  const html = emailHtml(doc, args.origin).replace("</body>", `${unsubscribeFooterHtml(args.because, unsubscribeHref)}</body>`);
  return { subject: fillText(args.subject, values), html, text: richTextToPlain(doc) + unsubscribeFooterText(args.because, unsubscribeHref) };
}

/** One person's message, for Postmark's batch API. */
export function campaignMessage(
  args: { campaignId: string; subject: string; body: RichDoc; because: string; origin: string },
  recipient: Recipient,
): PostmarkEmail & { Metadata: Record<string, string> } {
  const content = campaignContent(args, recipient.firstName);
  return {
    From: `Limicon <${TEAM_EMAIL}>`,
    To: recipient.email,
    ReplyTo: TEAM_EMAIL,
    Subject: content.subject,
    HtmlBody: content.html,
    TextBody: content.text,
    Metadata: { campaign: args.campaignId },
  };
}

/** Splits `items` into runs of at most `size`. */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** What Postmark reported about a campaign's or automation's emails, as counts. */
export type EmailStats = {
  sent: number;
  failed: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  spam: number;
  unsubscribed: number;
};

/** `part` of `whole` as a whole-number percentage, or a dash when nothing was sent. */
export function rate(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–";
}
