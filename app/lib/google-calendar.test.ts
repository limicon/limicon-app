import { describe, expect, test } from "vitest";

import {
  contentHash,
  inviteEvent,
  inviteEventId,
  liminalEvent,
  planChanges,
  publicEvent,
  publicEventId,
  subscribeLinks,
  type CalendarSession,
} from "./google-calendar";

const APP = "https://app.example.org";
const SESSION_ID = "0f8e2a3c-1b2d-4e5f-8a9b-0c1d2e3f4a5b";
const MEMBER = "11111111-2222-4333-8444-555555555555";

const session = (overrides: Partial<CalendarSession> = {}): CalendarSession => ({
  id: SESSION_ID,
  title: "Soil, seeds; and ☀️, together",
  published: true,
  startsAt: new Date("2027-03-14T17:00:00Z"),
  endsAt: new Date("2027-03-14T18:00:00Z"),
  timeZone: "America/New_York",
  sessionTypes: ["dialog"],
  meetingLink: "https://zoom.example/j/1",
  city: null,
  venueNote: null,
  hosts: ["Ada Host", "Co Host"],
  yearRound: false,
  editionId: 1,
  ...overrides,
});

const guest = { profileId: MEMBER, email: "m@example.org", hosting: false };
const before = new Date("2027-01-01T00:00:00Z");

describe("event ids", () => {
  test("use only the characters Google allows, and never change", () => {
    expect(publicEventId(SESSION_ID)).toBe("0f8e2a3c1b2d4e5f8a9b0c1d2e3f4a5b");
    expect(inviteEventId(SESSION_ID, MEMBER)).toMatch(/^[0-9a-v]{64}$/);
  });
});

describe("publicEvent", () => {
  test("shows the title, time and hosts, and keeps the meeting link for members", () => {
    const event = publicEvent(session(), APP);
    expect(event.summary).toBe("Soil, seeds; and ☀️, together");
    expect(event.start).toEqual({ dateTime: "2027-03-14T17:00:00.000Z", timeZone: "America/New_York" });
    expect(event.description).toContain("Hosted by Ada Host, Co Host.");
    expect(event.description).toContain(`${APP}/members/schedule/${SESSION_ID}`);
    expect(JSON.stringify(event)).not.toContain("zoom.example");
    expect(event.location).toBe("Online");
    expect(event.attendees).toBeUndefined();
  });

  test("gives the city for in-person sessions", () => {
    expect(publicEvent(session({ sessionTypes: ["in_person"], city: "Boulder" }), APP).location).toBe("Boulder");
  });
});

describe("inviteEvent", () => {
  test("invites one member, with the app's Join link in place of the meeting's address, hiding guests", () => {
    const event = inviteEvent(session(), APP, guest);
    const join = `${APP}/members/schedule/${SESSION_ID}/join`;
    expect(event.attendees).toEqual([{ email: "m@example.org", responseStatus: "accepted" }]);
    expect(event.location).toBe(join);
    expect(event.description).toContain(`Join: ${join}`);
    expect(JSON.stringify(event)).not.toContain("zoom.example");
    expect(event.description).toContain("cancel your RSVP");
    expect(event.guestsCanSeeOtherGuests).toBe(false);
  });

  test("says when the link isn't up yet", () => {
    const event = inviteEvent(session({ meetingLink: null }), APP, guest);
    expect(event.location).toBeUndefined();
    expect(event.description).toContain("meeting link isn't up yet");
  });
});

test("a name or venue can't put a hidden link in an event, since Google reads descriptions as HTML", () => {
  const link = '<a href="https://evil.example">the venue</a>';
  const written = session({ sessionTypes: ["in_person"], venueNote: link, hosts: [`Ada ${link}`, "Bo & Co"], yearRound: true });
  for (const event of [publicEvent(written, APP), inviteEvent(written, APP, guest), liminalEvent(written, APP, "https://liminal.example.org")]) {
    expect(event.description).not.toMatch(/[<>]/);
  }
  expect(publicEvent(written, APP).description).toContain("Bo & Co.");
  expect(inviteEvent(written, APP, guest).description).toContain("‹a href=");
});

describe("planChanges", () => {
  const plan = (args: Partial<Parameters<typeof planChanges>[0]>) =>
    planChanges({ sessionId: SESSION_ID, session: session(), guests: [], sent: [], appUrl: APP, now: before, ...args });

  test("adds a new session's event and its members' invites", async () => {
    const changes = await plan({ guests: [guest] });
    expect(changes.map((c) => [c.kind, c.profileId])).toEqual([["upsert", null], ["upsert", MEMBER]]);
  });

  test("changes nothing when what was sent still matches", async () => {
    const sent = [
      { calendar: "schedule" as const, profileId: null, email: null, contentHash: await contentHash(publicEvent(session(), APP)) },
      { calendar: "invites" as const, profileId: MEMBER, email: guest.email, contentHash: await contentHash(inviteEvent(session(), APP, guest)) },
    ];
    expect(await plan({ guests: [guest], sent })).toEqual([]);
  });

  test("updates events when the session moves", async () => {
    const sent = [
      { calendar: "schedule" as const, profileId: null, email: null, contentHash: await contentHash(publicEvent(session(), APP)) },
      { calendar: "invites" as const, profileId: MEMBER, email: guest.email, contentHash: await contentHash(inviteEvent(session(), APP, guest)) },
    ];
    const moved = session({ startsAt: new Date("2027-03-14T19:00:00Z"), endsAt: new Date("2027-03-14T20:00:00Z") });
    const changes = await plan({ session: moved, guests: [guest], sent });
    expect(changes.map((c) => [c.kind, c.profileId, c.kind === "upsert" && c.existed])).toEqual([
      ["upsert", null, true],
      ["upsert", MEMBER, true],
    ]);
  });

  test("cancels the invite of a member who is no longer going", async () => {
    const sent = [
      { calendar: "schedule" as const, profileId: null, email: null, contentHash: await contentHash(publicEvent(session(), APP)) },
      { calendar: "invites" as const, profileId: MEMBER, email: guest.email, contentHash: "old" },
    ];
    expect(await plan({ sent })).toEqual([{ kind: "remove", calendar: "invites", profileId: MEMBER, eventId: inviteEventId(SESSION_ID, MEMBER) }]);
  });

  test("removes everything when a session is unpublished or deleted", async () => {
    const sent = [
      { calendar: "schedule" as const, profileId: null, email: null, contentHash: "a" },
      { calendar: "invites" as const, profileId: MEMBER, email: guest.email, contentHash: "b" },
    ];
    for (const gone of [session({ published: false }), null]) {
      const changes = await plan({ session: gone, guests: [guest], sent });
      expect(changes.map((c) => [c.kind, c.profileId])).toEqual([["remove", null], ["remove", MEMBER]]);
    }
  });

  test("leaves the invites of a session that has ended alone", async () => {
    const sent = [{ calendar: "invites" as const, profileId: MEMBER, email: guest.email, contentHash: "old" }];
    const changes = await plan({ sent, now: new Date("2027-04-01T00:00:00Z") });
    expect(changes.map((c) => [c.kind, c.profileId])).toEqual([["upsert", null]]);
  });
});

describe("the Liminal Calendar calendar", () => {
  const LIMINAL = "https://liminal.example.org";
  const plan = (args: Partial<Parameters<typeof planChanges>[0]>) =>
    planChanges({ sessionId: SESSION_ID, session: session(), guests: [], sent: [], appUrl: APP, liminalUrl: LIMINAL, now: before, ...args });
  const where = (changes: Awaited<ReturnType<typeof plan>>) => changes.map((c) => [c.kind, c.calendar]);

  test("holds year-round sessions, and Limicon Schedule only Limicon's dates", async () => {
    expect(where(await plan({}))).toEqual([["upsert", "schedule"]]);
    expect(where(await plan({ session: session({ yearRound: true }) }))).toEqual([["upsert", "schedule"], ["upsert", "liminal"]]);
    expect(where(await plan({ session: session({ yearRound: true, editionId: null }) }))).toEqual([["upsert", "liminal"]]);
    // Until Liminal Calendar is set up, the sync leaves it alone.
    expect(where(await plan({ session: session({ yearRound: true }), liminalUrl: null }))).toEqual([["upsert", "schedule"]]);
  });

  test("takes a session off when it's no longer year round", async () => {
    const sent = [
      { calendar: "schedule" as const, profileId: null, email: null, contentHash: await contentHash(publicEvent(session(), APP)) },
      { calendar: "liminal" as const, profileId: null, email: null, contentHash: "old" },
    ];
    expect(await plan({ sent })).toEqual([{ kind: "remove", calendar: "liminal", profileId: null, eventId: publicEventId(SESSION_ID) }]);
  });

  test("says a Limicon date is for ticket holders, and links a later one to Liminal Calendar", () => {
    expect(liminalEvent(session({ yearRound: true }), APP, LIMINAL).description).toContain(`Register: ${APP}/tickets`);
    const later = liminalEvent(session({ yearRound: true, editionId: null }), APP, LIMINAL);
    expect(later.description).toContain(`${LIMINAL}/events/${SESSION_ID}`);
    expect(later.description).not.toContain("zoom.example");
    expect(later.source.title).toBe("Liminal Calendar");
  });
});

test("subscribeLinks", () => {
  const links = subscribeLinks("abc123@group.calendar.google.com");
  expect(links.google).toBe("https://calendar.google.com/calendar/u/0/r?cid=abc123%40group.calendar.google.com");
  expect(links.webcal).toBe("webcal://calendar.google.com/calendar/ical/abc123%40group.calendar.google.com/public/basic.ics");
});
