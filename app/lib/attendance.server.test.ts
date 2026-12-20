import { describe, expect, test } from "vitest";

import { joinSession, setAttendance } from "./attendance.server";
import type { Db } from "./db.server";
import { listAttendees } from "./rsvps.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`a-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

/** A session starting `startsIn` from now ('-10 minutes' has started), with a host, a registered member and a waitlisted one. */
async function setUp(tx: Db, startsIn: string) {
  const [edition] = await tx<{ id: number }[]>`
    insert into public.editions (year) values (2096) on conflict (year) do update set year = excluded.year returning id
  `;
  const [session] = await tx<{ id: string }[]>`
    insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published, meeting_link)
    values (${edition!.id}, 'Attendance test', '{dialog}', now() + ${startsIn}::interval,
            now() + ${startsIn}::interval + interval '1 hour', 'UTC', true, 'https://zoom.us/j/9')
    returning id
  `;
  const [host, guest, waiting, stranger] = [await account(tx), await account(tx), await account(tx), await account(tx)];
  await tx`insert into public.session_hosts (session_id, profile_id, role) values (${session!.id}, ${host}, 'host')`;
  await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${session!.id}, ${guest}, 'registered')`;
  await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${session!.id}, ${waiting}, 'waitlisted')`;
  return { editionId: edition!.id, sessionId: session!.id, host, guest, waiting, stranger };
}

async function attended(tx: Db, sessionId: string) {
  const rows = await tx<{ profileId: string }[]>`
    select profile_id as "profileId" from public.session_attendance where session_id = ${sessionId}
  `;
  return rows.map((row) => row.profileId);
}

describe("joinSession", () => {
  test("opens the meeting for its hosts and members with a place, and records members who join while it's on", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, sessionId, host, guest, waiting, stranger } = await setUp(tx, "-10 minutes");
      expect(await joinSession(tx, { sessionId, userId: host, editionId })).toBe("https://zoom.us/j/9");
      expect(await joinSession(tx, { sessionId, userId: guest, editionId })).toBe("https://zoom.us/j/9");
      expect(await joinSession(tx, { sessionId, userId: guest, editionId })).toBe("https://zoom.us/j/9");
      expect(await joinSession(tx, { sessionId, userId: waiting, editionId })).toBeNull();
      expect(await joinSession(tx, { sessionId, userId: stranger, editionId })).toBeNull();
      expect(await joinSession(tx, { sessionId, userId: guest, editionId: editionId + 1 })).toBeNull();
      expect(await joinSession(tx, { sessionId: "not-a-session", userId: guest, editionId })).toBeNull();
      // Hosts are always counted as there, so only the member is recorded.
      expect(await attended(tx, sessionId)).toEqual([guest]);
    });
  });

  test("counts a join from 15 minutes before the start, but not earlier", async () => {
    await inRolledBackTransaction(async (tx) => {
      const tomorrow = await setUp(tx, "1 day");
      expect(await joinSession(tx, { sessionId: tomorrow.sessionId, userId: tomorrow.guest, editionId: tomorrow.editionId })).toBe("https://zoom.us/j/9");
      expect(await attended(tx, tomorrow.sessionId)).toEqual([]);

      const soon = await setUp(tx, "10 minutes");
      await joinSession(tx, { sessionId: soon.sessionId, userId: soon.guest, editionId: soon.editionId });
      expect(await attended(tx, soon.sessionId)).toEqual([soon.guest]);
    });
  });

  test("doesn't count a join after the session ends", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, sessionId, guest } = await setUp(tx, "-2 hours");
      await joinSession(tx, { sessionId, userId: guest, editionId });
      expect(await attended(tx, sessionId)).toEqual([]);
    });
  });
});

describe("setAttendance", () => {
  test("lets hosts tick off who came, RSVP or not, once the session is about to start", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, sessionId, host, guest, waiting, stranger } = await setUp(tx, "-10 minutes");
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${stranger}, ${editionId}, 'comp')`;

      expect(await setAttendance(tx, { sessionId, hostId: host, profileId: waiting, attended: true })).toBe(true);
      expect(await setAttendance(tx, { sessionId, hostId: host, profileId: stranger, attended: true })).toBe(true);
      expect(await setAttendance(tx, { sessionId, hostId: host, profileId: stranger, attended: true })).toBe(true);
      // Hosts are there already; non-hosts can't mark anyone.
      expect(await setAttendance(tx, { sessionId, hostId: host, profileId: host, attended: true })).toBe(false);
      expect(await setAttendance(tx, { sessionId, hostId: guest, profileId: guest, attended: true })).toBe(false);
      expect((await attended(tx, sessionId)).sort()).toEqual([stranger, waiting].sort());

      // RSVPs made in one transaction share a time, so their order isn't fixed here.
      const list = await listAttendees(tx, { sessionId, userId: host });
      expect(list).toHaveLength(3);
      expect(list).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: guest, status: "registered", attended: false }),
        expect.objectContaining({ id: waiting, status: "waitlisted", attended: true }),
      ]));
      expect(list![2]).toMatchObject({ id: stranger, status: null, attended: true });

      expect(await setAttendance(tx, { sessionId, hostId: host, profileId: waiting, attended: false })).toBe(true);
      expect(await attended(tx, sessionId)).toEqual([stranger]);
    });
  });

  test("refuses before the session is about to start, and people without a ticket or RSVP", async () => {
    await inRolledBackTransaction(async (tx) => {
      const later = await setUp(tx, "1 day");
      expect(await setAttendance(tx, { sessionId: later.sessionId, hostId: later.host, profileId: later.guest, attended: true })).toBe(false);
      const now = await setUp(tx, "-10 minutes");
      expect(await setAttendance(tx, { sessionId: now.sessionId, hostId: now.host, profileId: now.stranger, attended: true })).toBe(false);
      expect(await attended(tx, later.sessionId)).toEqual([]);
      expect(await attended(tx, now.sessionId)).toEqual([]);
    });
  });
});
