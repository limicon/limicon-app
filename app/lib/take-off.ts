/** What taking a session off the calendar affects: its RSVPs, and whether it has ended. */
export type TakeOffImpact = { registered: number; ended: boolean };

/**
 * Who loses their place, and who hears about it, when a published session comes off the calendar.
 * Google's email about a cancelled invite is the only notice; members with a place, hosts and
 * co-hosts can have invites. A session that has ended keeps its RSVPs (`uninviteOnTakeOff`), but
 * its invites are still cancelled.
 */
export function takeOffNotice({ registered, ended }: TakeOffImpact): string {
  if (ended) {
    return "This session has ended, so its RSVPs are kept. Its calendar invites are cancelled, and Google may email the people who have them.";
  }
  const sentences = whoHears(registered);
  if (registered > 0) sentences.push("If the session is published again, members will need to RSVP again.");
  return sentences.join(" ");
}

/**
 * Who loses their place, and who hears about it, when a published session is deleted. Its RSVPs
 * go with it, ended or not, and the calendar sync cancels every invite.
 */
export function deleteNotice({ registered, ended }: TakeOffImpact): string {
  if (ended) {
    return "This session has ended. Its RSVPs are deleted with it, and its calendar invites are cancelled, so Google may email the people who have them.";
  }
  return whoHears(registered).join(" ");
}

function whoHears(registered: number): string[] {
  const members =
    registered === 0
      ? "No members have RSVPed."
      : registered === 1
        ? "The 1 member with a place will be uninvited. If they have a calendar invite, Google will email them that it was cancelled."
        : `The ${registered} members with a place will be uninvited, and Google will email those with a calendar invite that it was cancelled.`;
  return [members, "Google will also email any hosts and co-hosts who have a calendar invite."];
}
