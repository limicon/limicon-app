/**
 * Who may open the Members area. An account alone opens nothing: a ticket for the current
 * edition does, and so does holding any role (admins and helpers such as a Bookkeeper). An
 * deactivated account opens nothing, whatever it holds, whether the member or an admin
 * deactivated it (AUTH-4, MSG-4).
 */
export type MembershipStatus = "member" | "needs-ticket" | "signed-out" | "deactivated";

export type Membership = {
  status: MembershipStatus;
  /** The current edition (the one with the latest year), or null before any exists. */
  edition: { id: number; year: number; firstDay: string | null; lastDay: string | null } | null;
  /** Holds an admin permission and isn't deactivated. */
  isAdmin: boolean;
  /**
   * May start a new session with the Host a Session form: admins always, members while an admin
   * has the form on in Settings and Limicon hasn't ended (CAL-9). Hosts can still edit sessions
   * they already have.
   */
  canHost: boolean;
  /**
   * The current edition's end time, set in Admin → Settings, has passed. Members' Host a Session
   * form and Schedule close by themselves then, so nobody has to switch them off; Community,
   * Content and the rest stay open. Admins keep both.
   */
  ended: boolean;
  /**
   * Holds a comp ticket but hasn't finished the registration questions and agreements, which
   * ticket buyers do before paying. The Members area stays closed until they're done, even to admins.
   */
  mustRegister: boolean;
  /** Deactivated by the member, not by an admin. */
  selfDeactivated: boolean;
};

/**
 * Where someone lands after signing in: members go into the Members area, deactivated accounts
 * to why it's closed, and everyone else to registration, since a ticket is what an account is for.
 */
export function landingPath(status: MembershipStatus): string {
  if (status === "deactivated") return "/members-only";
  return status === "member" ? "/members" : "/tickets";
}

/**
 * Whether Register leads anywhere. While registration is closed, admins can still try it out, and
 * ticket holders finish registering or see that they're done.
 */
export function canRegister(status: MembershipStatus, open: boolean): boolean {
  return open || status === "member";
}

export function membershipStatus(facts: {
  signedIn: boolean;
  hasTicket: boolean;
  isAdmin: boolean;
  deactivated?: boolean;
}): MembershipStatus {
  if (!facts.signedIn) return "signed-out";
  if (facts.deactivated) return "deactivated";
  return facts.hasTicket || facts.isAdmin ? "member" : "needs-ticket";
}
