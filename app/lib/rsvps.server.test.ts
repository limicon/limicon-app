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

async function session(tx: Db, opts: { published?: boolean; past?: boolean } = {}) {
  // One test edition, shared by every session a test makes.
  const [edition] = await tx<{ id: number }[]>`
    insert into public.editions (year) values (2103)
    on conflict (year) do update set year = excluded.year
    returning id
  `;
  const startsAt = opts.past ? "2001-01-01T12:00:00Z" : "2099-03-17T12:00:00Z";
  const [row] = await tx<{ id: string }[]>`
    insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published)
    values (${edition!.id}, 'RSVP test', '{dialog}', ${startsAt},
            ${startsAt}::timestamptz + interval '1 hour', 'UTC', ${opts.published ?? true})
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
      const [sessionId, host] = [await session(tx), await account(tx)];
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${sessionId}, ${host}, 'co-host')`;
      expect(await rsvp(tx, { sessionId, userId: host })).toBe("hosting");
      expect(await getRsvpSummary(tx, sessionId, host)).toMatchObject({ registered: 0, mine: "hosting" });
    });
  });
});

describe("cancelRsvp", () => {
  test("removes only the member's own RSVP", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sessionId = await session(tx);
      const [first, second] = [await account(tx), await account(tx)];
      for (const userId of [first, second]) await rsvp(tx, { sessionId, userId });

      await cancelRsvp(tx, { sessionId, userId: first });

      expect(await getRsvpSummary(tx, sessionId, first)).toEqual({ registered: 1, mine: null });
      expect(await getRsvpSummary(tx, sessionId, second)).toEqual({ registered: 1, mine: "registered" });
    });
  });
});

describe("a session's attendees", () => {
  test("are listed for its hosts, with emails only for active accounts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sessionId = await session(tx);
      const host = await account(tx);
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${sessionId}, ${host}, 'co-host')`;
      const [going, deactivated] = [await account(tx), await account(tx)];
      await tx`update public.profiles set deactivated_at = now() where id = ${deactivated}`;
      for (const [i, userId] of [going, deactivated].entries()) {
        await rsvp(tx, { sessionId, userId });
        await tx`update public.session_rsvps set created_at = now() + ${`${i} seconds`}::interval where profile_id = ${userId}`;
      }

      const attendees = await listAttendees(tx, { sessionId, userId: host, isAdmin: false });
      expect(attendees?.map((person) => [person.id, person.status])).toEqual([
        [going, "registered"],
        [deactivated, "registered"],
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
        expect(await listAttendees(tx, { ...args, isAdmin: false })).toBeNull();
        expect(await listAttendeeEmails(tx, args)).toBeNull();
      }
    });
  });
});
