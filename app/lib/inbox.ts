/**
 * The team inbox's rules (docs/feature-admin-console.md → The team inbox), apart from the database:
 * topics, a thread's status, the shape of replies and forwards, and reading the forms.
 */
import { CONTACT_SUBJECTS, TEAM_EMAIL } from "./contact";
import type { PostmarkEmail } from "./postmark.server";
import { plainToRichText, readRichText, richTextToPlain, type RichDoc } from "./rich-text";
import { normalizeEmail } from "./validation";
import { isUuid } from "./uuid";

/** What a thread is about: each contact form subject, then everything else. */
export const INBOX_TOPICS = [
  ...CONTACT_SUBJECTS.map((s) => ({ value: s.value as string, label: s.label })),
  { value: "other", label: "Other emails" },
];

/**
 * The admins' own subject, for emails only holders of the Admin role may see. It isn't in
 * INBOX_TOPICS: nobody outside is offered it, and every admin sees its emails, so it has no watchers.
 */
export const ADMIN_TOPIC = "admin";

/** The subjects a new email can be filed under. */
export function composeTopics(isAdmin: boolean): { value: string; label: string }[] {
  return isAdmin ? [...INBOX_TOPICS, { value: ADMIN_TOPIC, label: "Admin (only admins see it)" }] : INBOX_TOPICS;
}

export function topicLabel(topic: string): string {
  if (topic === ADMIN_TOPIC) return "Admin";
  return INBOX_TOPICS.find((t) => t.value === topic)?.label ?? "Other emails";
}

export function isTopic(value: unknown): value is string {
  return INBOX_TOPICS.some((t) => t.value === value);
}

export const INBOX_FOLDERS = ["inbox", "starred", "drafts", "sent", "deleted"] as const;
export type InboxFolder = (typeof INBOX_FOLDERS)[number];

export function parseFolder(value: string | null): InboxFolder {
  return INBOX_FOLDERS.includes(value as InboxFolder) ? (value as InboxFolder) : "inbox";
}

/** Deleted threads are erased for good this many days after deletion. */
export const DELETED_DAYS = 30;

/** `body` counts a message's words; `rich` its formatted document, as JSON. */
export const INBOX_LIMITS = { subject: 300, body: 20000, rich: 200000, signature: 2000, note: 2000 } as const;

/**
 * Replied: the team has answered since the last incoming message, from the app, from Gmail or by
 * ticking Replied. Otherwise it needs attention ("unread") until someone owns it and they've opened
 * its latest message; then it's read.
 */
export type ThreadStatus = "unread" | "read" | "replied";

export function threadStatus(t: { assignedTo: string | null; readAt: Date | null; repliedAt: Date | null }): ThreadStatus {
  if (t.repliedAt) return "replied";
  return t.assignedTo && t.readAt ? "read" : "unread";
}

export function replySubject(subject: string): string {
  return /^re:/i.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim()}`;
}

export function forwardSubject(subject: string): string {
  return /^fwd?:/i.test(subject.trim()) ? subject.trim() : `Fwd: ${subject.trim()}`;
}

/** What a reply or new email starts with: room to write, then the admin's signature. */
export function startingBody(signature: string | null): string {
  return signature?.trim() ? `\n\n${signature.trim()}` : "";
}

/** A reply or new email's starting document: room to write, then the admin's signature. */
export function startingDoc(signature: string | null): RichDoc {
  return plainToRichText(startingBody(signature));
}

/** The line above a quoted message: "On …, … wrote:". */
export function quoteIntro(m: { fromName: string | null; fromEmail: string; createdAt: Date }): string {
  const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(m.createdAt);
  const who = m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail;
  return `On ${when} UTC, ${who} wrote:`;
}

/** The earlier message under a reply, in the usual "On …, … wrote:" form. */
export function quoteMessage(m: { fromName: string | null; fromEmail: string; createdAt: Date; body: string }): string {
  const quoted = m.body.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n");
  return `${quoteIntro(m)}\n${quoted}`;
}

/**
 * The Reply-To address that brings a reply back to its thread: Postmark's inbound address with the
 * thread's token as its mailbox hash, such as abc123+token@inbound.postmarkapp.com.
 */
export function replyAddress(inboundAddress: string, token: string): string | null {
  const at = inboundAddress.lastIndexOf("@");
  if (at < 1) return null;
  return `${inboundAddress.slice(0, at)}+${token}${inboundAddress.slice(at)}`;
}

/**
 * An email from the inbox, from team@. Replies come back to the thread through the inbound address
 * once it's set, else to team@ in Gmail. Gmail gets no copy: the app keeps the conversation.
 */
export function outgoingEmail(args: { to: string; subject: string; body: string; html?: string; inboundAddress: string | null; token: string }): PostmarkEmail {
  const back = args.inboundAddress ? replyAddress(args.inboundAddress, args.token) : null;
  return {
    From: `Limicon <${TEAM_EMAIL}>`,
    To: args.to,
    ReplyTo: back ?? TEAM_EMAIL,
    Subject: args.subject,
    TextBody: args.body,
    ...(args.html ? { HtmlBody: args.html } : {}),
  };
}

/** Postmark's inbound webhook payload, the fields the inbox reads. */
export type InboundPayload = {
  MessageID?: string;
  FromName?: string;
  FromFull?: { Email?: string; Name?: string };
  From?: string;
  OriginalRecipient?: string;
  Subject?: string;
  TextBody?: string;
  StrippedTextReply?: string;
  HtmlBody?: string;
  MailboxHash?: string;
  Attachments?: unknown[];
  Headers?: { Name?: string; Value?: string }[];
};

export type InboundEmail = {
  messageId: string | null;
  fromName: string | null;
  fromEmail: string;
  subject: string;
  body: string;
  /** The thread token from the address's mailbox hash, when it is one. */
  token: string | null;
  /** From team@ itself, by its domain's signature: a reply someone sent from Gmail. */
  fromTeam: boolean;
};

/**
 * Whether an inbound email carries a valid DKIM signature from the domain in its From address, by
 * Postmark's SpamAssassin check. SPF and DKIM_VALID aren't enough: they pass for whatever domain the
 * sender controls. Postmark leaves the header out when it couldn't scan the email, and a sender can
 * write one of their own, so none or several counts as unsigned.
 */
export function signedByAuthor(headers: InboundPayload["Headers"]): boolean {
  if (!Array.isArray(headers)) return false;
  const tests = headers.filter((h) => typeof h?.Name === "string" && h.Name.toLowerCase() === "x-spam-tests");
  return tests.length === 1 && String(tests[0]!.Value ?? "").split(",").some((test) => test.trim() === "DKIM_VALID_AU");
}

const UNVERIFIED_TEAM = `[This says it's from ${TEAM_EMAIL}, but we couldn't confirm that. Check with the team before trusting it.]`;

/**
 * The HTML's text without its tags, scripts and styles, with a new line where a block ends. Reads
 * the HTML once from start to end, since anyone can email the inbox and a pattern that searches
 * ahead from every "<" takes minutes on a small email made of them.
 */
function withoutTags(html: string): string {
  let text = "";
  let at = 0;
  // Element names with no closing tag further on, so it's searched for only once.
  const unclosed = new Set<string>();
  while (at < html.length) {
    const open = html.indexOf("<", at);
    const close = open < 0 ? -1 : html.indexOf(">", open + 1);
    if (close < 0) return text + html.slice(at);
    text += html.slice(at, open);
    at = close + 1;
    // A tag's name comes first, so a long tag's attributes aren't searched.
    const [, slash, name = ""] = /^(\/?)([a-z][a-z0-9]*)/i.exec(html.slice(open + 1, Math.min(close, open + 20))) ?? [];
    const element = name.toLowerCase();
    if (element === "br" || (slash && /^(p|div|li|tr|h\d)$/.test(element))) text += "\n";
    if (!slash && (element === "script" || element === "style") && !unclosed.has(element)) {
      const end = new RegExp(`</${element}>`, "gi");
      end.lastIndex = at;
      if (end.exec(html)) at = end.lastIndex;
      else unclosed.add(element);
    }
  }
  return text;
}

/** Plain text from an HTML body, for mail that came without a text part. Shown as text, never as HTML. */
export function htmlToText(html: string): string {
  return withoutTags(html)
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Text without NUL characters, which Postgres refuses. */
const storable = (text: string) => text.replaceAll("\0", "");

/** Reads an inbound email; null when it has no usable sender. */
export function parseInbound(p: InboundPayload): InboundEmail | null {
  const fromEmail = normalizeEmail(p.FromFull?.Email ?? p.From);
  if (!fromEmail) return null;
  const name = storable(p.FromFull?.Name ?? p.FromName ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const text = storable(p.StrippedTextReply?.trim() || p.TextBody?.trim() || (p.HtmlBody ? htmlToText(p.HtmlBody) : ""));
  const attachments = p.Attachments?.length ?? 0;
  const note = attachments ? `\n\n[${attachments === 1 ? "1 attachment" : `${attachments} attachments`} not shown here: see team@ in Gmail.]` : "";
  const hash = p.MailboxHash?.trim() ?? "";
  // Anyone can write team@ as the sender, so without its signature the email is filed as incoming.
  const claimsTeam = fromEmail === TEAM_EMAIL;
  const fromTeam = claimsTeam && signedByAuthor(p.Headers);
  const warning = claimsTeam && !fromTeam ? `${UNVERIFIED_TEAM}\n\n` : "";
  return {
    messageId: p.MessageID?.trim() || null,
    fromName: name || null,
    fromEmail,
    subject: (storable(p.Subject ?? "").replace(/\s+/g, " ").trim() || "(no subject)").slice(0, INBOX_LIMITS.subject),
    body: (warning + (text || "(no message)") + note).slice(0, 100000),
    token: isUuid(hash) ? hash.toLowerCase() : null,
    fromTeam,
  };
}

/** Checks the Basic auth Postmark sends with each inbound post against the secret, any user name. */
export function checkBasicAuth(header: string | null, secret: string): boolean {
  if (!header?.startsWith("Basic ")) return false;
  let decoded: string;
  try {
    decoded = atob(header.slice(6).trim());
  } catch {
    return false;
  }
  const password = decoded.slice(decoded.indexOf(":") + 1);
  if (decoded.indexOf(":") < 0 || password.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= password.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

/** The first words of a message, for the list. */
export function snippet(body: string, max = 120): string {
  const flat = body
    .split("\n")
    .filter((line) => !line.startsWith(">"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** A list's date: the time today, the month and day this year, the full date before that. */
export function listDate(value: Date, now: Date, zone: string): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  if (day(value) === day(now)) return new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(value);
  const sameYear = day(value).slice(0, 4) === day(now).slice(0, 4);
  return new Intl.DateTimeFormat("en-US", sameYear ? { timeZone: zone, month: "short", day: "numeric" } : { timeZone: zone, dateStyle: "medium" }).format(value);
}

/** A full date and time, for a message's header. */
export function fullDate(value: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(value);
}

type FormLike = { get(name: string): unknown };

function text(form: FormLike, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

/**
 * A formatted message posted from the editor as JSON in `body`: its words, for search, quoting
 * and the email's plain-text part, and the document itself, or null when it's empty.
 */
export type MessageBody = { body: string; bodyRich: RichDoc | null };

function readBody(form: FormLike): MessageBody & { tooBig: boolean } {
  const raw = text(form, "body");
  const bodyRich = readRichText(raw);
  return { body: richTextToPlain(bodyRich), bodyRich, tooBig: raw.length > INBOX_LIMITS.rich };
}

export type ComposeInput = { to: string; subject: string; topic: string } & MessageBody;
export type ComposeErrors = Partial<Record<"to" | "subject" | "topic" | "body", string>>;

/**
 * A new email's fields. `strict` is for sending: a draft may be saved half written, but only
 * within the limits. Only admins can file one under Admin; from anyone else it's refused, so an
 * email meant to be private never lands where others can read it. `group` is the one To names, if any.
 */
export function parseCompose(form: FormLike, strict: boolean, { isAdmin = false, group = null }: { isAdmin?: boolean; group?: { name: string } | null } = {}): { ok: true; value: ComposeInput } | { ok: false; input: ComposeInput; errors: ComposeErrors } {
  const { tooBig, ...body } = readBody(form);
  const topic = text(form, "topic");
  const input: ComposeInput = {
    to: text(form, "to").trim(),
    subject: text(form, "subject").replace(/\s+/g, " ").trim(),
    topic: isTopic(topic) || (isAdmin && topic === ADMIN_TOPIC) ? topic : "other",
    ...body,
  };
  const errors: ComposeErrors = {};
  if (topic === ADMIN_TOPIC && !isAdmin) errors.topic = "Only admins can file emails under Admin. Choose another subject.";
  const to = group?.name ?? normalizeEmail(input.to);
  if (input.to && !to) errors.to = "Enter an email address such as name@example.com, or a group's name.";
  else if (strict && !input.to) errors.to = "Enter who it's to.";
  if (input.subject.length > INBOX_LIMITS.subject) errors.subject = `Keep the subject under ${INBOX_LIMITS.subject} characters.`;
  else if (strict && !input.subject) errors.subject = "Enter a subject.";
  if (input.body.length > INBOX_LIMITS.body || tooBig) errors.body = `Keep the message under ${INBOX_LIMITS.body} characters.`;
  else if (strict && !input.body.trim()) errors.body = "Write a message.";
  if (Object.keys(errors).length) return { ok: false, input, errors };
  return { ok: true, value: { ...input, to: to ?? "" } };
}

/** A reply's text. */
export function parseReply(form: FormLike, strict: boolean): ({ ok: true } & MessageBody) | ({ ok: false; error: string } & MessageBody) {
  const { tooBig, ...body } = readBody(form);
  if (body.body.length > INBOX_LIMITS.body || tooBig) return { ok: false, ...body, error: `Keep the reply under ${INBOX_LIMITS.body} characters.` };
  if (strict && !body.body.trim()) return { ok: false, ...body, error: "Write a reply." };
  return { ok: true, ...body };
}

/** Forward's choice: an admin, by id from `admins`, any email address, or the `group` the address box names. */
export function parseForward(form: FormLike, admins: { id: string }[], group: { name: string } | null = null):
  | { ok: true; to: { profileId: string } | { email: string }; note: string }
  | { ok: false; error: string } {
  const admin = text(form, "toAdmin");
  const email = text(form, "toEmail").trim();
  const note = text(form, "note").trim();
  if (note.length > INBOX_LIMITS.note) return { ok: false, error: `Keep the note under ${INBOX_LIMITS.note} characters.` };
  if (admin && email) return { ok: false, error: "Choose an admin or enter an email address, not both." };
  if (admin) {
    if (!admins.some((a) => a.id === admin)) return { ok: false, error: "Choose an admin from the list." };
    return { ok: true, to: { profileId: admin }, note };
  }
  const address = group?.name ?? normalizeEmail(email);
  if (!email) return { ok: false, error: "Choose an admin or enter an email address." };
  if (!address) return { ok: false, error: "Enter an email address such as name@example.com, or a group's name." };
  return { ok: true, to: { email: address }, note };
}

/** The text of an email forwarded to an outside address: the note, then the whole conversation. */
export function forwardBody(
  note: string,
  thread: { subject: string },
  messages: { fromName: string | null; fromEmail: string; toEmail: string; createdAt: Date; body: string }[],
): string {
  const parts = messages.map((m) => {
    const when = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(m.createdAt);
    const from = m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail;
    return `From: ${from}\nDate: ${when} UTC\nTo: ${m.toEmail}\n\n${m.body}`;
  });
  return [note, "", "---------- Forwarded conversation ----------", `Subject: ${thread.subject}`, "", parts.join("\n\n----------\n\n")].join("\n").replace(/^\n+/, "");
}

/** A suggestion for the To box: a member's account, or an address on the mailing list. */
export type Recipient = { name: string | null; email: string; source: "member" | "mailing-list" };

/** A group the To box suggests, which goes in it by name. */
export type GroupRecipient = { name: string; people: number; source: "group" };

/**
 * One list of suggestions from members and the mailing list, an address once, as the member when
 * it's both. Those whose name or address starts with `q` come first; otherwise members do.
 */
export function mergeRecipients(
  q: string,
  members: { name: string | null; email: string }[],
  contacts: { name: string | null; email: string }[],
  limit = 8,
): Recipient[] {
  const term = q.trim().toLowerCase();
  const starts = (r: { name: string | null; email: string }) =>
    r.email.toLowerCase().startsWith(term) || (r.name ?? "").toLowerCase().split(/\s+/).some((word) => word.startsWith(term));
  const seen = new Set<string>();
  const all: Recipient[] = [];
  for (const [list, source] of [[members, "member"], [contacts, "mailing-list"]] as const) {
    for (const r of list) {
      const email = r.email.toLowerCase();
      if (seen.has(email)) continue;
      seen.add(email);
      all.push({ name: r.name?.trim() || null, email, source });
    }
  }
  // A stable sort keeps each list's own order within the first matches and the rest.
  return all.sort((a, b) => Number(starts(b)) - Number(starts(a))).slice(0, limit);
}
