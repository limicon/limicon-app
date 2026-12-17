/**
 * The emails the app sends by itself when something happens, such as a ticket confirmation, listed
 * on the console's Emails → Automations tab (docs/feature-admin-console.md → Emails). Admins edit
 * each one's subject and wording there; the wording here is what each starts with. `{fields}` in
 * the wording are filled in for each email.
 */
import { plainToRichText, type RichDoc } from "./rich-text";
import type { PostmarkStream } from "./postmark.server";

export const AUTOMATION_CATEGORIES = ["Tickets", "Sessions", "Hosts", "Notifications", "Organizing Team"] as const;
export type AutomationCategory = (typeof AUTOMATION_CATEGORIES)[number];

export type AutomationField = { name: string; help: string; sample: string };

export type Automation = {
  key: string;
  category: AutomationCategory;
  name: string;
  /** When it's sent and to whom. */
  when: string;
  stream: PostmarkStream;
  /** Whether the app sends it yet. One that doesn't is ready to word, and starts sending once its code is built. */
  sending: boolean;
  fields: AutomationField[];
  subject: string;
  body: RichDoc;
};

const FIRST_NAME: AutomationField = { name: "first name", help: "Their first name", sample: "Ada" };
const YEAR: AutomationField = { name: "year", help: "This Limicon's year", sample: "2027" };
const MEMBERS_LINK: AutomationField = { name: "members link", help: "The Members area's address", sample: "https://limicon.org/members" };
const SESSION_TITLE: AutomationField = { name: "session title", help: "The session's title", sample: "Listening Circle" };
const SESSION_TIME: AutomationField = { name: "session time", help: "When the session is, in their time zone", sample: "Friday, March 5, 10:00–11:30 AM CST" };
const SESSION_LINK: AutomationField = { name: "session link", help: "The session's page", sample: "https://limicon.org/members/schedule/…" };
const PERSON: AutomationField = { name: "person", help: "Who did it", sample: "Grace Hopper" };
const WHERE: AutomationField = { name: "where", help: "The post it's on: Community or Updates", sample: "Community" };
const EXCERPT: AutomationField = { name: "excerpt", help: "The start of what they wrote", sample: "Loved this session, thank you…" };
const LINK: AutomationField = { name: "link", help: "Where to read it", sample: "https://limicon.org/members/community" };

/** Wording a paragraph per line. Paragraphs already have space between them, so blank lines are dropped. */
const text = (lines: string[]) => plainToRichText(lines.filter((line) => line !== "").join("\n"));

export const AUTOMATIONS: Automation[] = [
  {
    key: "ticket_confirmation",
    category: "Tickets",
    name: "Ticket confirmation",
    when: "When someone's ticket purchase goes through. Stripe sends the receipt separately.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, YEAR, MEMBERS_LINK],
    subject: "You're in: your Limicon {year} ticket",
    body: text([
      "Hi {first name},",
      "",
      "Thank you for joining Limicon {year}. Your ticket is confirmed, and the Members area is open to you: {members link}",
      "",
      "See you there,",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "comp_ticket",
    category: "Tickets",
    name: "Comp ticket given",
    when: "When an admin gives someone a free ticket.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, YEAR, MEMBERS_LINK],
    subject: "A ticket to Limicon {year}, on us",
    body: text([
      "Hi {first name},",
      "",
      "The Organizing Team has given you a ticket to Limicon {year}. Sign in to the Members area to get started: {members link}",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "session_changed",
    category: "Sessions",
    name: "Session time changed",
    when: "To everyone who RSVPed, when a session's date or time changes.",
    stream: "account-and-sessions",
    sending: false,
    fields: [FIRST_NAME, SESSION_TITLE, SESSION_TIME, SESSION_LINK],
    subject: "New time: {session title}",
    body: text([
      "Hi {first name},",
      "",
      "{session title}, which you RSVPed to, has a new time: {session time}.",
      "",
      "See the session: {session link}",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "session_cancelled",
    category: "Sessions",
    name: "Session cancelled",
    when: "To everyone who RSVPed, when a session is taken off the calendar.",
    stream: "account-and-sessions",
    sending: false,
    fields: [FIRST_NAME, SESSION_TITLE, SESSION_TIME],
    subject: "Cancelled: {session title}",
    body: text([
      "Hi {first name},",
      "",
      "{session title}, on {session time}, has been cancelled. We're sorry to miss it with you.",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "host_published",
    category: "Hosts",
    name: "Session published",
    when: "To the host, when their session goes on the calendar.",
    stream: "account-and-sessions",
    sending: false,
    fields: [FIRST_NAME, SESSION_TITLE, SESSION_TIME, SESSION_LINK],
    subject: "Your session is on the calendar: {session title}",
    body: text([
      "Hi {first name},",
      "",
      "{session title} is on the Limicon calendar for {session time}. Thank you for hosting!",
      "",
      "See it, or make changes: {session link}",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "host_reminder",
    category: "Hosts",
    name: "Hosting reminder",
    when: "To the host, the day before each session they host.",
    stream: "account-and-sessions",
    sending: false,
    fields: [FIRST_NAME, SESSION_TITLE, SESSION_TIME, SESSION_LINK],
    subject: "Tomorrow: {session title}",
    body: text([
      "Hi {first name},",
      "",
      "A reminder that you're hosting {session title} on {session time}. If it doesn't have a meeting link yet, please add one: {session link}",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "host_follow_up",
    category: "Hosts",
    name: "After your session",
    when: "To the host, after each session they host.",
    stream: "account-and-sessions",
    sending: false,
    fields: [FIRST_NAME, SESSION_TITLE, SESSION_LINK],
    subject: "Thank you for hosting {session title}",
    body: text([
      "Hi {first name},",
      "",
      "Thank you for hosting {session title}. When you have a moment, please share your recording or files and tell us how it went, from the session's page: {session link}",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "notify_mention",
    category: "Notifications",
    name: "Someone mentions me",
    when: "Ten minutes after someone @mentions a member, or an admin tags @everyone, if they chose this in Settings and haven't read it in the app by then.",
    stream: "notifications",
    sending: true,
    fields: [FIRST_NAME, PERSON, WHERE, EXCERPT, LINK],
    subject: "{person} mentioned you on {where}",
    body: text(["Hi {first name},", "", "{person} mentioned you on {where}:", "", "“{excerpt}”", "", "Read it: {link}"]),
  },
  {
    key: "notify_reply",
    category: "Notifications",
    name: "Someone replies to my comment",
    when: "Ten minutes after someone replies to a member's comment, if they chose this in Settings and haven't read it in the app by then.",
    stream: "notifications",
    sending: true,
    fields: [FIRST_NAME, PERSON, WHERE, EXCERPT, LINK],
    subject: "{person} replied to your comment",
    body: text(["Hi {first name},", "", "{person} replied to your comment on {where}:", "", "“{excerpt}”", "", "Read it: {link}"]),
  },
  {
    key: "notify_comment",
    category: "Notifications",
    name: "Someone comments on my post",
    when: "Ten minutes after someone comments on a member's post, if they chose this in Settings and haven't read it in the app by then.",
    stream: "notifications",
    sending: true,
    fields: [FIRST_NAME, PERSON, WHERE, EXCERPT, LINK],
    subject: "{person} commented on your post",
    body: text(["Hi {first name},", "", "{person} commented on your post on {where}:", "", "“{excerpt}”", "", "Read it: {link}"]),
  },
  {
    key: "notify_update_post",
    category: "Notifications",
    name: "A new post on Updates",
    when: "When the Organizing Team posts on Updates and chooses to email it: to members who chose this in Settings, or to all members for a notice everyone needs.",
    stream: "updates",
    sending: true,
    fields: [FIRST_NAME, { name: "title", help: "The post's title", sample: "Opening night" }, LINK],
    subject: "Limicon update: {title}",
    body: text(["Hi {first name},", "", "The Organizing Team posted a new update: {title}", "", "Read it: {link}"]),
  },
  {
    key: "tension_alert",
    category: "Organizing Team",
    name: "Host asks for support",
    when: "To team@limicon.org, when a host's feedback reports tensions or asks for support.",
    stream: "account-and-sessions",
    sending: true,
    fields: [{ name: "host", help: "The host's name", sample: "Ada Lovelace" }, SESSION_TITLE, { name: "form link", help: "The feedback in the console", sample: "https://limicon.org/admin/forms/submissions" }],
    subject: "A host asked for support: {session title}",
    body: text(["{host} reported tensions or asked for support after hosting {session title}.", "", "Read their feedback: {form link}"]),
  },
];

export function findAutomation(key: unknown): Automation | null {
  return AUTOMATIONS.find((a) => a.key === key) ?? null;
}

/** The sample values of an automation's fields, for previewing it. */
export function sampleValues(automation: Automation): Record<string, string> {
  return Object.fromEntries(automation.fields.map((f) => [f.name, f.sample]));
}
