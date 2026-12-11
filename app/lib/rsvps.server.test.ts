import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { cancelRsvp, getRsvpSummary, listAttendeeEmails, listAttendees, rsvp } from "./rsvps.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`r-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

async function session(tx: Db, opts: { capacity?: number; waitlist?: boolean; published?: boolean; past?: boolean } = {}) {
  // One test edition, shared by every session a test makes.
  const [edition] = await tx<{ id: number }[]>`
    insert into public.editions (year) values (2103)
    on conflict (year) do update set year = excluded.year
    returning id
  `;
  const startsAt = opts.past ? "2001-01-01T12:00:00Z" : "2099-03-17T12:00:00Z";
  const [row] = await tx<{ id: string }[]>`
    insert into public.sessions (edition_id, title, theme, session_types, starts_at, ends_at, time_zone, published, max_participants, waitlist_enabled)
    values (${edition!.id}, 'RSVP test', 'Consciousness Exploration', '{dialog}', ${startsAt},
            ${startsAt}::timestamptz + interval '1 hour', 'UTC', ${opts.published ?? true}, ${opts.capacity ?? null}, ${opts.waitlist ?? false})
    returning id
  `;
  return row!.id;
}

describe("rsvp", () => {
  test("registers a member once, and counts them", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [sessionId, member] = [await session(tx), await account(tx)];
      expect(await rsvp(tx, { sessionId, userId: member })).toBe("registered");
      expect(await rsvp(tx, { sessionId, userId: member })).toBe("registered");
      expect(await getRsvpSummary(tx, sessionId, member)).toMatchObject({ registered: 1, mine: "registered" });
    });
  });

  test("a full session waitlists when the host keeps a waitlist, and refuses otherwise", async () => {
    await inRolledBackTransaction(async (tx) => {
      const withWaitlist = await session(tx, { capacity: 1, waitlist: true });
      const without = await session(tx, { capacity: 1 });
      const [first, second] = [await account(tx), await account(tx)];

      expect(await rsvp(tx, { sessionId: withWaitlist, userId: first })).toBe("registered");
      expect(await rsvp(tx, { sessionId: withWaitlist, userId: second })).toBe("waitlisted");
      expect(await rsvp(tx, { sessionId: without, userId: first })).toBe("registered");
      expect(await rsvp(tx, { sessionId: without, userId: second })).toBe("full");
    });
  });

  test("refuses drafts, finished sessions and ids that aren't sessions", async () => {
    await inRolledBackTransaction(async (tx) => {
      const member = await account(tx);
      expect(await rsvp(tx, { sessionId: await session(tx, { published: false }), userId: member })).toBe("not-found");
      expect(await rsvp(tx, { sessionId: await session(tx, { past: true }), userId: member })).toBe("not-found");
      expect(await rsvp(tx, { sessionId: "nope", userId: member })).toBe("not-found");
    });
  });

  test("hosts and co-hosts are going without an RSVP", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [sessionId, host] = [await session(tx, { capacity: 1 }), await account(tx)];
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${sessionId}, ${host}, 'co-host')`;
      expect(await rsvp(tx, { sessionId, userId: host })).toBe("hosting");
      expect(await getRsvpSummary(tx, sessionId, host)).toMatchObject({ registered: 0, mine: "hosting" });
    });
  });
});

describe("cancelRsvp", () => {
  test("frees the place for the earliest waitlisted member", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sessionId = await session(tx, { capacity: 1, waitlist: true });
      const [first, second, third] = [await account(tx), await account(tx), await account(tx)];
      for (const userId of [first, second, third]) await rsvp(tx, { sessionId, userId });

      await cancelRsvp(tx, { sessionId, userId: first });

      expect((await getRsvpSummary(tx, sessionId, first)).mine).toBeNull();
      expect((await getRsvpSummary(tx, sessionId, second)).mine).toBe("registered");
      expect(await getRsvpSummary(tx, sessionId, third)).toMatchObject({ registered: 1, waitlisted: 1, mine: "waitlisted" });
    });
  });

  test("leaving the waitlist promotes no one", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sessionId = await session(tx, { capacity: 1, waitlist: true });
      const [first, second, third] = [await account(tx), await account(tx), await account(tx)];
      for (const userId of [first, second, third]) await rsvp(tx, { sessionId, userId });

      await cancelRsvp(tx, { sessionId, userId: second });

      expect(await getRsvpSummary(tx, sessionId, third)).toMatchObject({ registered: 1, waitlisted: 1, mine: "waitlisted" });
    });
  });

  test("promotes no one once the session has ended, so nobody gains a place after the fact", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sessionId = await session(tx, { capacity: 1, waitlist: true });
      const [first, second] = [await account(tx), await account(tx)];
      for (const userId of [first, second]) await rsvp(tx, { sessionId, userId });
      await tx`update public.sessions set starts_at = '2001-01-01T12:00:00Z', ends_at = '2001-01-01T13:00:00Z' where id = ${sessionId}`;

      await cancelRsvp(tx, { sessionId, userId: first });

      expect(await getRsvpSummary(tx, sessionId, second)).toMatchObject({ registered: 0, waitlisted: 1, mine: "waitlisted" });
      expect(await rsvp(tx, { sessionId, userId: first })).toBe("not-found");
    });
  });
});

describe("a session's attendees", () => {
  test("are listed for its hosts, with emails only for active accounts that have a place", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sessionId = await session(tx, { capacity: 2, waitlist: true });
      const host = await account(tx);
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${sessionId}, ${host}, 'co-host')`;
      const [going, deactivated, waiting] = [await account(tx), await account(tx), await account(tx)];
      await tx`update public.profiles set deactivated_at = now() where id = ${deactivated}`;
      for (const [i, userId] of [going, deactivated, waiting].entries()) {
        await rsvp(tx, { sessionId, userId });
        await tx`update public.session_rsvps set created_at = now() + ${`${i} seconds`}::interval where profile_id = ${userId}`;
      }

      const attendees = await listAttendees(tx, { sessionId, userId: host });
      expect(attendees?.map((person) => [person.id, person.status])).toEqual([
        [going, "registered"],
        [deactivated, "registered"],
        [waiting, "waitlisted"],
      ]);
      expect(attendees?.[1]?.hasProfile).toBe(false);
      const [user] = await tx<{ email: string }[]>`select email from auth.users where id = ${going}`;
      expect(await listAttendeeEmails(tx, { sessionId, userId: host })).toEqual([user!.email]);
    });
  });

  test("are kept from everyone else, including members who are going", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [sessionId, going] = [await session(tx), await account(tx)];
      await rsvp(tx, { sessionId, userId: going });
      for (const args of [{ sessionId, userId: going }, { sessionId: "not-a-session", userId: going }]) {
        expect(await listAttendees(tx, args)).toBeNull();
        expect(await listAttendeeEmails(tx, args)).toBeNull();
      }
    });
  });
});
