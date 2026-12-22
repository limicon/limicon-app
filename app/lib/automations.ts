/**
 * The emails the app sends by itself when something happens, such as a ticket confirmation, listed
 * on the console's Emails → Automations tab (docs/feature-admin-console.md → Emails). Admins edit
 * each one's subject and wording there; the wording here is what each starts with. `{fields}` in
 * the wording are filled in for each email.
 */
import { plainToRichText, type RichDoc } from "./rich-text";
import type { PostmarkStream } from "./postmark.server";

export const AUTOMATION_CATEGORIES = ["Tickets", "Hosts", "Notifications", "Organizing Team"] as const;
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
const SESSION_LINK: AutomationField = { name: "session link", help: "Where hosts edit the session", sample: "https://limicon.org/members/host/…" };
const PERSON: AutomationField = { name: "person", help: "Who did it", sample: "Grace Hopper" };
const WHERE: AutomationField = { name: "where", help: "The post it's on: Community Discussions or Updates", sample: "Community Discussions" };
const EXCERPT: AutomationField = { name: "excerpt", help: "The start of what they wrote", sample: "Loved this session, thank you…" };
const GUIDELINES_LINK: AutomationField = { name: "guidelines link", help: "The host guidelines", sample: "https://limicon.org/members/host/guidelines" };
const SETTINGS_LINK: AutomationField = { name: "settings link", help: "Their console Settings, to change what they're emailed", sample: "https://limicon.org/admin/settings" };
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
    key: "host_reminder",
    category: "Hosts",
    name: "Hosting reminder",
    when: "To each host and co-host, a day before each Limicon session they host.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, SESSION_TITLE, SESSION_TIME, SESSION_LINK, GUIDELINES_LINK],
    subject: "Thank you for hosting {session title}",
    body: text([
      "Hi {first name},",
      "",
      "Thank you for co-creating Limicon and hosting a session! {session title} is on {session time}.",
      "",
      "Before then, please take a moment to review the host guidelines: {guidelines link}",
      "",
      "If your session doesn't have a meeting link yet, please add one: {session link}",
      "",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "host_follow_up",
    category: "Hosts",
    name: "After your session",
    when: "To each host and co-host, after each Limicon session they host, unless they've already sent its Session Host Feedback or the form is hidden.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, SESSION_TITLE, { name: "form link", help: "Their Session Host Feedback form for this session", sample: "https://limicon.org/members/feedback/host/…" }],
    subject: "Thank you for hosting {session title}",
    body: text([
      "Hi {first name},",
      "",
      "Thank you again for co-creating Limicon and hosting {session title}. We'd love to hear how it went. Please fill in your Session Host Feedback: {form link}",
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
    key: "admin_alert",
    category: "Organizing Team",
    name: "Something an admin asked to hear about",
    when: "To each person with a role, as it happens, for what they ticked in their console Settings: a task, a tag, an email in the inbox, a report or a ticket sale.",
    stream: "notifications",
    sending: true,
    fields: [
      FIRST_NAME,
      { name: "what", help: "What happened", sample: "Grace Hopper gave you a task" },
      { name: "details", help: "The task, email or comment it's about", sample: "Book the opening circle" },
      { name: "link", help: "Where to see it in the console", sample: "https://limicon.org/admin/tasks/…" },
      SETTINGS_LINK,
    ],
    subject: "{what}",
    body: text(["Hi {first name},", "", "{what}:", "", "{details}", "", "Open it: {link}", "", "Choose what you're emailed about: {settings link}"]),
  },
  {
    key: "admin_update",
    category: "Organizing Team",
    name: "Scheduled update",
    when: "To each person with a role who schedules updates in their console Settings, at the times they chose, when something needs them. Their tasks, tags, emails and reports are listed below the wording.",
    stream: "notifications",
    sending: true,
    fields: [FIRST_NAME, { name: "count", help: "How much there is", sample: "4 things need you" }, SETTINGS_LINK],
    subject: "Your Limicon update: {count}",
    body: text(["Hi {first name},", "", "{count} in Limicon.", "", "Change when you get this: {settings link}"]),
  },
  {
    key: "tension_alert",
    category: "Organizing Team",
    name: "Host asks for support",
    when: "To team@limicon.org, when a host's feedback reports tensions or asks for support. Their answers are below the wording and attached as a file.",
    stream: "account-and-sessions",
    sending: true,
    fields: [{ name: "host", help: "The host's name", sample: "Ada Lovelace" }, SESSION_TITLE, { name: "form link", help: "The feedback in the console", sample: "https://limicon.org/admin/forms/submissions/host" }],
    subject: "A host asked for support: {session title}",
    body: text(["{host} reported tensions or asked for support after hosting {session title}. Their Session Host Feedback is below, and attached.", "", "Read it in the console: {form link}"]),
  },
  {
    key: "incident_report",
    category: "Organizing Team",
    name: "Incident report filed",
    when: "To team@limicon.org, when a member sends an incident report. Its answers are below the wording and attached as a file, unless the report is hidden from some admins: then the email only says one was filed.",
    stream: "account-and-sessions",
    sending: true,
    fields: [
      { name: "reporter", help: "Who sent it, or “A member” when it's hidden from some admins", sample: "Grace Hopper" },
      { name: "report link", help: "Incident reports in the console", sample: "https://limicon.org/admin/incidents" },
    ],
    subject: "New incident report",
    body: text(["{reporter} sent an incident report.", "", "Read it and mark it addressed in the console: {report link}"]),
  },
];

export function findAutomation(key: unknown): Automation | null {
  return AUTOMATIONS.find((a) => a.key === key) ?? null;
}

/** The sample values of an automation's fields, for previewing it. */
export function sampleValues(automation: Automation): Record<string, string> {
  return Object.fromEntries(automation.fields.map((f) => [f.name, f.sample]));
}
