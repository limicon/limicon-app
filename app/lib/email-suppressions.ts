/**
 * Addresses Postmark stopped sending to, by stream (`email_unsubscribes`): how the Users page and
 * Settings describe them, and which can be started again.
 */
import type { EmailStream } from "./email-tracking";

export type StoppedEmail = { stream: EmailStream; reason: "unsubscribe" | "spam" | "bounce" };

/** What each stream sends, as admins and members know it. */
export const STREAM_LABELS: Record<EmailStream, string> = {
  newsletters: "Newsletters and announcements",
  updates: "New posts in Announcements",
  notifications: "Notifications",
  "account-and-sessions": "Tickets, hosting and emails from the team",
};

const REASONS: Record<StoppedEmail["reason"], string> = {
  unsubscribe: "unsubscribed",
  spam: "marked one as spam",
  bounce: "their address bounced",
};

/** One line per stopped stream, such as "New posts in Announcements: unsubscribed". */
export function describeStopped(stopped: StoppedEmail[]): string[] {
  return stopped.map((s) => `${STREAM_LABELS[s.stream]}: ${REASONS[s.reason]}`);
}

/** Postmark never sends again to an address that marked its email as spam. */
export function canResubscribe(stopped: StoppedEmail): boolean {
  return stopped.reason !== "spam";
}
