/**
 * Rules for the automated emails waiting in `email_outbox` (docs/feature-admin-console.md →
 * Automations): who has asked for which, and how long a failed one waits before trying again.
 */
import type { EmailChoice } from "./email-choices";

/** Tries before an email is given up on. Its row stays, with the last error, for the team to see. */
export const MAX_ATTEMPTS = 5;

/** Minutes a failed email waits before its next try: 1, 4, 16, 64. */
export function retryDelayMinutes(attempts: number): number {
  return 4 ** Math.max(0, attempts - 1);
}

/** Whether a member's Settings ask for emails about `choice`. */
export function wantsEmail(settings: { emailNotifications: boolean; emailNotify: string[] }, choice: EmailChoice): boolean {
  return settings.emailNotifications && settings.emailNotify.includes(choice);
}

/** The Settings choice that covers a notification of this kind. An @everyone tag is a mention of its own. */
export function choiceForNotification(kind: string): EmailChoice | null {
  return kind === "mention" || kind === "everyone" || kind === "comment" || kind === "reply" ? kind : null;
}

/** What `{first name}` says when a member left theirs blank. */
export function firstNameOrThere(name: string | null | undefined): string {
  return name?.trim() || "there";
}
