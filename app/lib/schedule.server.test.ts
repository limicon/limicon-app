import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { getSessionDetails, listScheduledSessions, scheduleVersion, type ScheduleFilters } from "./schedule.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

const now = new Date("2027-03-17T12:00:00Z");
// A viewer with no RSVPs, unless a test sets one.
const upcoming: ScheduleFilters = {
  viewerId: "00000000-0000-0000-0000-000000000000",
  mineOnly: false,
  now,
  past: false,
  sessionType: null,
  keyword: null,
};

/** An edition with a host, a co-host and a handful of sessions around `now`. */
async function setUp(tx: Db) {
  const account = async (first: string | null, last: string | null) => {
    const [user] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role, raw_user_meta_data)
      values (gen_random_uuid(), ${`m-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated',
              ${tx.json({ given_name: first, family_name: last })})
      returning id
    `;
    return user!.id;
  };
  const host = await account("Ada", "Lovelace");
  const coHost = await account("Grace", "Hopper");
  const [edition] = await tx<{ id: number }[]>`insert into public.editions (year) values (2108) returning id`;
  const editionId = Number(edition!.id);

  const session = async (title: string, startsAt: string, opts: { published?: boolean; types?: string[]; description?: string } = {}) => {
    const [row] = await tx<{ id: string }[]>`
      insert into public.sessions (edition_id, title, description, session_types, starts_at, ends_at, time_zone, published)
      values (${editionId}, ${title}, ${opts.description ?? null},
              ${opts.types ?? ["dialog"]}::text[], ${startsAt}, ${startsAt}::timestamptz + interval '1 hour',
              'America/Toronto', ${opts.published ?? true})
      returning id
    `;
    await tx`insert into public.session_hosts (session_id, profile_id, role) values (${row!.id}, ${host}, 'host')`;
    return row!.id;
  };

  const later = await session("Later", "2027-03-18T15:00:00Z", { types: ["fun"] });
  const sooner = await session("Sooner", "2027-03-17T13:00:00Z", { description: "Mycelial networks" });
  const happening = await session("Happening now", "2027-03-17T11:30:00Z");
  const finished = await session("Finished", "2027-03-16T15:00:00Z");
  const draft = await session("Draft", "2027-03-17T14:00:00Z", { published: false });
  await tx`insert into public.session_hosts (session_id, profile_id, role) values (${sooner}, ${coHost}, 'co-host')`;
  return { editionId, host, coHost, ids: { later, sooner, happening, finished, draft } };
}

describe("listScheduledSessions", () => {
  test("lists published sessions not yet over, soonest first, with their hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId } = await setUp(tx);
      const sessions = await listScheduledSessions(tx, editionId, upcoming);
      expect(sessions.map((s) => s.title)).toEqual(["Happening now", "Sooner", "Later"]);
      expect(sessions[1]!.hosts).toEqual(["Ada Lovelace", "Grace Hopper"]);
    });
  });

  test("lists finished sessions most recent first when asked for the past", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId } = await setUp(tx);
      const sessions = await listScheduledSessions(tx, editionId, { ...upcoming, past: true });
      expect(sessions.map((s) => s.title)).toEqual(["Finished"]);
    });
  });

  test("lists every session starting within a calendar view's days, finished or not, soonest first", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId } = await setUp(tx);
      const range = { from: new Date("2027-03-16T00:00:00Z"), to: new Date("2027-03-18T00:00:00Z") };
      const titles = async (filters: Partial<ScheduleFilters>) =>
        (await listScheduledSessions(tx, editionId, { ...upcoming, range, ...filters })).map((s) => s.title);
      expect(await titles({})).toEqual(["Finished", "Happening now", "Sooner"]);
      expect(await titles({ past: true })).toEqual(["Finished", "Happening now", "Sooner"]);
      expect(await titles({ keyword: "mycelial" })).toEqual(["Sooner"]);
    });
  });

  test("filters by session type and keyword", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId } = await setUp(tx);
      const titles = async (filters: Partial<ScheduleFilters>) =>
        (await listScheduledSessions(tx, editionId, { ...upcoming, ...filters })).map((s) => s.title);

      expect(await titles({ sessionType: "fun" })).toEqual(["Later"]);
      expect(await titles({ keyword: "MYCELIAL" })).toEqual(["Sooner"]);
      expect(await titles({ keyword: "hopper" })).toEqual(["Sooner"]);
      expect(await titles({ keyword: "ada love" })).toEqual(["Happening now", "Sooner", "Later"]);
      expect(await titles({ keyword: "100%" })).toEqual([]);
    });
  });
});

describe("Hosting", () => {
  test("shows only the published sessions the viewer hosts or co-hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, coHost } = await setUp(tx);
      const hosting = await listScheduledSessions(tx, editionId, { ...upcoming, viewerId: coHost, hostingOnly: true });
      expect(hosting.map((s) => s.title)).toEqual(["Sooner"]);
    });
  });
});

describe("My Schedule", () => {
  test("shows only the sessions the viewer RSVPed to or hosts, with their status", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, coHost, ids } = await setUp(tx);
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${ids.happening}, ${coHost}, 'registered')`;

      const mine = await listScheduledSessions(tx, editionId, { ...upcoming, viewerId: coHost, mineOnly: true });
      expect(mine.map((s) => [s.title, s.myRsvp])).toEqual([
        ["Happening now", "registered"],
        ["Sooner", "hosting"],
      ]);

      const everything = await listScheduledSessions(tx, editionId, { ...upcoming, viewerId: coHost });
      expect(everything.find((s) => s.title === "Sooner")?.myRsvp).toBe("hosting");
    });
  });
});

describe("getSessionDetails", () => {
  test("says whether bots may record: only when the assistant is allowed, and to record", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, ids } = await setUp(tx);
      const allow = async (allowed: boolean, permissions: string[]) => {
        await tx`update public.sessions set ai_assistant_allowed = ${allowed}, ai_permissions = ${permissions}::text[] where id = ${ids.later}`;
        return (await getSessionDetails(tx, ids.later, editionId, host))!.botsMayRecord;
      };
      expect(await allow(false, [])).toBe(false);
      expect(await allow(true, ["transcription"])).toBe(false);
      expect(await allow(true, ["transcription", "recording"])).toBe(true);
    });
  });

  test("shows a published session, and whether the viewer hosts it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, coHost, ids } = await setUp(tx);
      expect(await getSessionDetails(tx, ids.sooner, editionId, host)).toMatchObject({ title: "Sooner", viewerHosts: true });
      expect(await getSessionDetails(tx, ids.later, editionId, coHost)).toMatchObject({ viewerHosts: false });
    });
  });

  test("offers the Join link only to members going to the session and its hosts, never the meeting's address", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, coHost, ids } = await setUp(tx);
      expect(await getSessionDetails(tx, ids.later, editionId, host)).toMatchObject({ canJoin: false, hasMeetingLink: false });
      await tx`update public.sessions set meeting_link = 'https://zoom.us/j/1' where id = ${ids.later}`;
      const canJoin = async (viewer: string) => {
        const session = await getSessionDetails(tx, ids.later, editionId, viewer);
        expect(session?.hasMeetingLink).toBe(true);
        expect(JSON.stringify(session)).not.toContain("zoom.us");
        return session?.canJoin;
      };

      expect(await canJoin(host)).toBe(true);
      expect(await canJoin(coHost)).toBe(false);
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${ids.later}, ${coHost}, 'registered')`;
      expect(await canJoin(coHost)).toBe(true);
    });
  });

  test("hides drafts, other editions' sessions and ids that aren't sessions", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, ids } = await setUp(tx);
      expect(await getSessionDetails(tx, ids.draft, editionId, host)).toBeNull();
      expect(await getSessionDetails(tx, ids.sooner, editionId + 1, host)).toBeNull();
      expect(await getSessionDetails(tx, "not-a-session", editionId, host)).toBeNull();
    });
  });
});

describe("scheduleVersion", () => {
  test("changes when a session is published, edited or deleted", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, ids } = await setUp(tx);
      const versions = [await scheduleVersion(tx, editionId)];
      await tx`update public.sessions set published = true where id = ${ids.draft}`;
      versions.push(await scheduleVersion(tx, editionId));
      await tx`update public.sessions set title = 'Renamed', updated_at = clock_timestamp() where id = ${ids.later}`;
      versions.push(await scheduleVersion(tx, editionId));
      await tx`delete from public.sessions where id = ${ids.finished}`;
      versions.push(await scheduleVersion(tx, editionId));
      expect(new Set(versions).size).toBe(4);
    });
  });
});

describe("session photos", () => {
  const photo = "3f2a1b4c-0000-4000-8000-000000000001.jpg";
  const avatar = "3f2a1b4c-0000-4000-8000-000000000002.png";

  test("carry the session's photo and its host's picture and name, for the fallback", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, ids } = await setUp(tx);
      await tx`update public.sessions set image_key = ${photo} where id = ${ids.sooner}`;
      await tx`update public.profiles set avatar_key = ${avatar} where id = ${host}`;
      const sessions = await listScheduledSessions(tx, editionId, upcoming);
      expect(sessions.find((s) => s.title === "Sooner")).toMatchObject({ imageKey: photo, hostAvatarKey: avatar, hostName: "Ada Lovelace" });
      expect(sessions.find((s) => s.title === "Later")).toMatchObject({ imageKey: null, hostAvatarKey: avatar });
      expect(await getSessionDetails(tx, ids.sooner, editionId, host)).toMatchObject({ imageKey: photo, hostAvatarKey: avatar });
    });
  });

  test("carry the image of the session's own event, for hosts without a picture", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, ids } = await setUp(tx);
      await tx`update public.editions set image_key = ${photo} where id = ${editionId}`;
      const later = (await listScheduledSessions(tx, editionId, upcoming)).find((s) => s.title === "Later");
      expect(later).toMatchObject({ imageKey: null, hostAvatarKey: null, eventImageKey: photo });
      expect(await getSessionDetails(tx, ids.later, editionId, host)).toMatchObject({ eventImageKey: photo });
    });
  });

  test("use the creator's picture over a co-host's", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, coHost, ids } = await setUp(tx);
      await tx`update public.sessions set created_by = ${coHost} where id = ${ids.later}`;
      await tx`update public.profiles set avatar_key = ${avatar} where id = ${host}`;
      const later = (await listScheduledSessions(tx, editionId, upcoming)).find((s) => s.title === "Later");
      expect(later).toMatchObject({ hostAvatarKey: null, hostName: "Grace Hopper" });
    });
  });

  test("refuse keys that aren't stored images", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ids } = await setUp(tx);
      await expect(tx`update public.sessions set image_key = 'https://example.org/x.png' where id = ${ids.sooner}`).rejects.toThrow(/sessions_image_key_is_image/);
    });
  });
});

describe("repeating series", () => {
  test("mark each published date that has another on the calendar, and not single sessions", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, host, ids } = await setUp(tx);
      const series = crypto.randomUUID();
      await tx`update public.sessions set series_id = ${series} where id in (${ids.happening}, ${ids.sooner}, ${ids.later}, ${ids.draft})`;
      const sessions = await listScheduledSessions(tx, editionId, upcoming);
      // The unpublished draft doesn't count.
      expect(sessions.map((s) => [s.title, s.recurring])).toEqual([
        ["Happening now", true],
        ["Sooner", true],
        ["Later", true],
      ]);
      expect(await getSessionDetails(tx, ids.later, editionId, host)).toMatchObject({ recurring: true });
      expect(await getSessionDetails(tx, ids.finished, editionId, host)).toMatchObject({ recurring: false });

      // A date whose only other date is a draft isn't marked.
      const pair = crypto.randomUUID();
      await tx`update public.sessions set series_id = ${pair} where id in (${ids.finished}, ${ids.draft})`;
      expect(await getSessionDetails(tx, ids.finished, editionId, host)).toMatchObject({ recurring: false });
    });
  });
});
