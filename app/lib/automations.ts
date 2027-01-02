/**
 * The emails the app sends by itself when something happens, such as a ticket confirmation, listed
 * on the console's Emails → Automations tab (docs/feature-admin-console.md → Emails). Admins edit
 * each one's subject and wording there; the wording here is what each starts with. `{fields}` in
 * the wording are filled in for each email.
 */
import { plainToRichText, type RichDoc, type RichNode } from "./rich-text";
import type { PostmarkStream } from "./postmark.server";

export const AUTOMATION_CATEGORIES = ["Tickets", "Hosts", "Notifications", "Organizing Team"] as const;
export type AutomationCategory = (typeof AUTOMATION_CATEGORIES)[number];

/** A category's tab on the Automations page, as its address names it. */
export function categorySlug(category: AutomationCategory): string {
  return category.toLowerCase().replaceAll(" ", "-");
}

/** The Automations page, open on a category's tab. */
export function automationsPath(category: AutomationCategory): string {
  return `/admin/automations?tab=${categorySlug(category)}`;
}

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
const WHERE: AutomationField = { name: "where", help: "The post it's on: Community Discussions or Announcements", sample: "Community Discussions" };
const EXCERPT: AutomationField = { name: "excerpt", help: "The start of what they wrote", sample: "Loved this session, thank you…" };
const GUIDELINES_LINK: AutomationField = { name: "guidelines link", help: "The host guidelines", sample: "https://limicon.org/members/host/guidelines" };
const SETTINGS_LINK: AutomationField = { name: "settings link", help: "Their console Settings, to change what they're emailed", sample: "https://limicon.org/admin/settings" };
const LINK: AutomationField = { name: "link", help: "Where to read it", sample: "https://limicon.org/members/community" };

/** Wording a paragraph per line. Paragraphs already have space between them, so blank lines are dropped. */
const text = (lines: string[]) => plainToRichText(lines.filter((line) => line !== "").join("\n"));

/** Wording as a bulleted list, an item per line. */
const bullets = (lines: string[]): RichNode => ({
  type: "bulletList",
  content: lines.map((line) => ({ type: "listItem", content: text([line]).content })),
});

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
    key: "ticket_unconnected",
    category: "Tickets",
    name: "Paid, email not connected",
    when: "15 minutes after someone pays for a ticket without an account, and again after 24 hours, if they haven't verified an email address yet. It goes to the address they gave Stripe.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, YEAR, { name: "finish link", help: "Where they connect their email, private to them", sample: "https://limicon.org/tickets" }],
    subject: "One more step for your Limicon {year} ticket",
    body: text([
      "Hi {first name},",
      "",
      "Thank you! Your payment for Limicon {year} went through. There's one step left: connecting your email address. Once you've verified it, your Limicon account is created and you can open the Members area.",
      "",
      "Connect your email address: {finish link}",
      "",
      "This link is just for you, so please don't forward it. If you have any questions, just reply to this email.",
      "",
      "Warmly,",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "registration_unfinished",
    category: "Tickets",
    name: "Registration not finished",
    when: "24 hours after someone with an account starts registering, if they haven't paid, while registration is open. New people give no email until they've paid, so it can't reach them. Someone who opened Stripe's payment page and left without paying gets it too. Once per person each Limicon.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, YEAR, { name: "registration link", help: "Where they pick up registering", sample: "https://limicon.org/tickets" }],
    subject: "Still interested in Limicon {year}?",
    body: text([
      "Hi {first name},",
      "",
      "We noticed you started registering for Limicon {year} but haven't finished yet. Are you still interested in joining us?",
      "",
      "If so, you can pick up where you left off: {registration link}",
      "",
      "Are there any questions we can answer for you? Just reply to this email, and we'll be glad to help.",
      "",
      "Warmly,",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "profile_unfinished",
    category: "Tickets",
    name: "Profile not filled in",
    when: "24 hours after someone finishes registering, if their profile's bio is still empty. Once per person each Limicon.",
    stream: "account-and-sessions",
    sending: true,
    fields: [FIRST_NAME, YEAR, { name: "profile link", help: "Where they fill in their profile", sample: "https://limicon.org/members/profile" }],
    subject: "One last step: your Limicon {year} profile",
    body: text([
      "Hi {first name},",
      "",
      "You have your ticket to Limicon {year}, and there's just one step left: filling out your profile.",
      "",
      "Your profile lets others see who else is in this space and make connections with you, even before Limicon has started. A few words about who you are and what you care about are enough to begin.",
      "",
      "Fill out your profile: {profile link}",
      "",
      "If you have any questions, just reply to this email.",
      "",
      "Warmly,",
      "The Limicon Organizing Team",
    ]),
  },
  {
    key: "event_reminder",
    category: "Tickets",
    name: "Limicon is next week",
    when: "To every ticket holder, a week before Limicon starts.",
    stream: "account-and-sessions",
    sending: true,
    fields: [
      FIRST_NAME,
      YEAR,
      { name: "start time", help: "When Limicon starts, in their time zone", sample: "Wednesday, March 17, 12:00 PM EDT" },
      { name: "profile link", help: "Where they edit their profile", sample: "https://limicon.org/members/profile" },
      { name: "settings link", help: "Their Settings in the Members area", sample: "https://limicon.org/members/settings" },
    ],
    subject: "Limicon {year} is next week",
    body: { type: "doc", content: [...text([
      "Hi {first name},",
      "",
      "Limicon {year} is next week! We begin on {start time}.",
      "",
      "Before then, please take a few minutes to get ready.",
      "",
      "1. Complete your profile. It helps other members find and connect with you, and it's what we use to suggest people you might like to meet: {profile link}",
      "",
      "2. Adjust your settings to your liking: {settings link}",
    ]).content, bullets([
      "Email notifications: what we email you about, such as mentions, replies and new announcements.",
      "AI: how much AI is part of your experience, including whether it can read your profile to suggest matches.",
      "Privacy: whether you're listed under All members, who sees your email address and RSVPs, and whether members can message you privately.",
      "Time zone: so session times show correctly for you.",
    ]), ...text([
      "You can find your settings at any time by clicking your profile picture at the top right of the page.",
      "",
      "See you next week,",
      "The Limicon Organizing Team",
    ]).content] },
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
    name: "A new post in Announcements",
    when: "When the Organizing Team posts in Announcements and chooses to email it: to members who chose this in Settings, or to all members for a notice everyone needs.",
    stream: "updates",
    sending: true,
    fields: [FIRST_NAME, { name: "title", help: "The post's title", sample: "Opening night" }, LINK],
    subject: "Limicon update: {title}",
    body: text(["Hi {first name},", "", "The Organizing Team posted a new announcement: {title}", "", "Read it: {link}"]),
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
    when: "To each person with a role who schedules updates in their console Settings, at the times they chose, when something needs them. Their tasks, tags, emails and reports are listed below the wording: overdue, due soon, new since their last update, then ongoing.",
    stream: "notifications",
    sending: true,
    fields: [FIRST_NAME, { name: "count", help: "How much there is", sample: "4 things need you" }, SETTINGS_LINK],
    subject: "Admin Tasks",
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
    when: "To team@limicon.org, when a member sends an incident report. Its answers are below the wording and attached as a file, unless the report is hidden from someone: then the email only says one was filed. Nothing is sent when the reporter ticked the box to hide it from an admin they tagged, since every admin can open team@.",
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
