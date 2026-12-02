/** What taking a session off the calendar affects: its RSVPs, and whether it has ended. */
export type TakeOffImpact = { registered: number; waitlisted: number; ended: boolean };

/**
 * Who loses their place, and who hears about it, when a published session comes off the calendar.
 * Google's email about a cancelled invite is the only notice. Members with a place, hosts and
 * co-hosts can have invites; waitlisted members never do. A session that has ended keeps its
 * RSVPs (`uninviteOnTakeOff`), but its invites are still cancelled.
 */
export function takeOffNotice({ registered, waitlisted, ended }: TakeOffImpact): string {
  if (ended) {
    return "This session has ended, so its RSVPs are kept. Its calendar invites are cancelled, and Google may email the people who have them.";
  }
  const sentences: string[] = [];
  if (registered > 0) {
    sentences.push(
      registered === 1
        ? "The 1 member with a place will be uninvited. If they have a calendar invite, Google will email them that it was cancelled."
        : `The ${registered} members with a place will be uninvited, and Google will email those with a calendar invite that it was cancelled.`,
    );
  }
  if (waitlisted > 0) {
    sentences.push(
      waitlisted === 1
        ? "The 1 member on the waitlist will lose their spot, but won't get an email."
        : `The ${waitlisted} members on the waitlist will lose their spots, but won't get an email.`,
    );
  }
  if (sentences.length === 0) sentences.push("No members have RSVPed.");
  sentences.push("Google will also email any hosts and co-hosts who have a calendar invite.");
  if (registered + waitlisted > 0) sentences.push("If the session is published again, members will need to RSVP again.");
  return sentences.join(" ");
}
