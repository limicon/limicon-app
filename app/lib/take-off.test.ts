import { describe, expect, test } from "vitest";

import { deleteNotice, takeOffNotice } from "./take-off";

describe("deleteNotice", () => {
  test("says who loses their place and who is emailed, without asking members to RSVP again", () => {
    expect(deleteNotice({ registered: 5, waitlisted: 2, ended: false })).toBe(
      "The 5 members with a place will be uninvited, and Google will email those with a calendar invite that it was cancelled. " +
        "The 2 members on the waitlist will lose their spots, but won't get an email. " +
        "Google will also email any hosts and co-hosts who have a calendar invite.",
    );
  });

  test("says an ended session's RSVPs go with it", () => {
    expect(deleteNotice({ registered: 5, waitlisted: 0, ended: true })).toContain("Its RSVPs are deleted with it");
  });
});

describe("takeOffNotice", () => {
  test("counts places and the waitlist separately, and promises the waitlist no email", () => {
    expect(takeOffNotice({ registered: 5, waitlisted: 2, ended: false })).toBe(
      "The 5 members with a place will be uninvited, and Google will email those with a calendar invite that it was cancelled. " +
        "The 2 members on the waitlist will lose their spots, but won't get an email. " +
        "Google will also email any hosts and co-hosts who have a calendar invite. " +
        "If the session is published again, members will need to RSVP again.",
    );
  });

  test("reads naturally for one member", () => {
    const notice = takeOffNotice({ registered: 1, waitlisted: 1, ended: false });
    expect(notice).toContain("The 1 member with a place will be uninvited.");
    expect(notice).toContain("The 1 member on the waitlist will lose their spot, but won't get an email.");
  });

  test("says hosts and co-hosts may be emailed when nobody has RSVPed", () => {
    expect(takeOffNotice({ registered: 0, waitlisted: 0, ended: false })).toBe(
      "No members have RSVPed. Google will also email any hosts and co-hosts who have a calendar invite.",
    );
  });

  test("says an ended session keeps its RSVPs, though its invites are cancelled", () => {
    expect(takeOffNotice({ registered: 5, waitlisted: 2, ended: true })).toBe(
      "This session has ended, so its RSVPs are kept. Its calendar invites are cancelled, and Google may email the people who have them.",
    );
  });
});
