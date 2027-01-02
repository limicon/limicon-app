/** Someone who RSVPed to a session or came to it, as its hosts see them. */
export type Attendee = {
  id: string;
  name: string;
  /** Their RSVP; null when they came without one. */
  status: "registered" | null;
  /** Whether they joined through the Join link or a host ticked them off. */
  attended: boolean;
  /** Whether their profile page opens: not for deactivated accounts or people without a ticket now. */
  hasProfile: boolean;
  /** How many minutes before the start they followed the Join link, or null if they came later or were ticked off by hand. */
  minutesEarly: number | null;
};

/** How long before a session starts its RSVP button also opens the meeting. */
export const JOIN_WINDOW_MS = 15 * 60_000;

/** Whether an RSVP now should go straight into the meeting: from 15 minutes before the start until the end. */
export function canJoinNow(session: { startsAt: Date; endsAt: Date }, now: number): boolean {
  return now >= new Date(session.startsAt).getTime() - JOIN_WINDOW_MS && now < new Date(session.endsAt).getTime();
}

/** The longest address every common email app opens whole; longer ones can lose people off the end. */
const MAILTO_MAX = 1800;

/**
 * A `mailto:` address that starts an email with everyone in BCC, so no one sees anyone else's
 * address. Null when it's too long to rely on, and the host pastes the addresses in instead.
 */
export function bccMailto(emails: string[], subject: string): string | null {
  const bcc = emails.map((email) => encodeURIComponent(email).replaceAll("%40", "@")).join(",");
  const href = `mailto:?bcc=${bcc}&subject=${encodeURIComponent(subject)}`;
  return href.length > MAILTO_MAX ? null : href;
}
