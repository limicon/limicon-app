import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { saveSessionContent } from "./feedback.server";
import { contentFileShared, hostsEndedSession, listProgress, listSharedContent, saveProgress } from "./session-content.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`c-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

async function setUp(tx: Db, privacy: string, ended = true) {
  const [edition] = await tx<{ id: number }[]>`
    insert into public.editions (year) values (2097) on conflict (year) do update set year = excluded.year returning id
  `;
  const startsAt = ended ? "2001-01-01T12:00:00Z" : "2099-03-17T12:00:00Z";
  const [session] = await tx<{ id: string }[]>`
    insert into public.sessions (edition_id, title, theme, session_types, starts_at, ends_at, time_zone, published, privacy)
    values (${edition!.id}, 'Content test', 'Consciousness Exploration', '{dialog}', ${startsAt},
            ${startsAt}::timestamptz + interval '1 hour', 'UTC', true, ${privacy})
    returning id
  `;
  const [host, guest, member] = [await account(tx), await account(tx), await account(tx)];
  await tx`insert into public.session_hosts (session_id, profile_id, role) values (${session!.id}, ${host}, 'host')`;
  await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${session!.id}, ${guest}, 'registered')`;
  return { editionId: edition!.id, sessionId: session!.id, host, guest, member };
}

const slides = "content/3f2a0000-0000-4000-8000-000000000001.pdf";
const video = "content/3f2a0000-0000-4000-8000-000000000002.mp4";

describe("session content", () => {
  test("only hosts of a session that has ended may upload", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ended = await setUp(tx, "members");
      expect(await hostsEndedSession(tx, ended.host, ended.editionId)).toBe(true);
      expect(await hostsEndedSession(tx, ended.guest, ended.editionId)).toBe(false);
      const upcoming = await setUp(tx, "members", false);
      expect(await hostsEndedSession(tx, upcoming.host, upcoming.editionId)).toBe(false);
    });
  });

  test("a participants-only recording reaches only its hosts, registered participants and admins", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, sessionId, host, guest, member } = await setUp(tx, "participants");
      await saveSessionContent(tx, host, editionId, sessionId, {
        files: [{ key: slides, name: "Slides.pdf", size: 1 }],
        recordingLink: null,
        recordingFiles: [{ key: video, name: "Video.mp4", size: 1, role: "video" }],
      });

      for (const viewer of [host, guest]) {
        expect(await listSharedContent(tx, editionId, viewer, false)).toMatchObject([{ sessionId, recordingVisible: true }]);
        expect(await contentFileShared(tx, video, viewer, false)).toBe(true);
      }
      expect(await listSharedContent(tx, editionId, member, false)).toMatchObject([{ sessionId, recordingVisible: false }]);
      expect(await contentFileShared(tx, video, member, false)).toBe(false);
      expect(await contentFileShared(tx, video, member, true)).toBe(true);
      // The session's other files are for every member.
      expect(await contentFileShared(tx, slides, member, false)).toBe(true);
      expect(await contentFileShared(tx, "content/3f2a0000-0000-4000-8000-000000000009.pdf", member, false)).toBe(false);
    });
  });

  test("stamps when each recording was added, and keeps it when the form is saved again", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { editionId, sessionId, host } = await setUp(tx, "members");
      const recording = { key: video, name: "Video.mp4", size: 1, role: "video" as const };
      await saveSessionContent(tx, host, editionId, sessionId, { files: [], recordingLink: "https://zoom.us/rec/x", recordingFiles: [recording] });
      const [first] = await listSharedContent(tx, editionId, host, false);
      await tx`update public.session_content set recording_files = jsonb_set(recording_files, '{0,addedAt}', '"2001-01-02T00:00:00.000Z"'),
        recording_link_added_at = '2001-01-02T00:00:00Z'`;
      await saveSessionContent(tx, host, editionId, sessionId, { files: [], recordingLink: "https://zoom.us/rec/x", recordingFiles: [recording] });
      const [again] = await listSharedContent(tx, editionId, host, false);
      expect(first!.recordingFiles[0]!.addedAt).toEqual(expect.any(String));
      expect(again!.recordingFiles[0]!.addedAt).toBe("2001-01-02T00:00:00.000Z");
      expect(again!.recordingLinkAddedAt).toEqual(new Date("2001-01-02T00:00:00Z"));
    });
  });

  test("keeps each member's own place in a recording", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { host, guest } = await setUp(tx, "members");
      await saveProgress(tx, guest, video, { position: 30, duration: 600, finished: false });
      await saveProgress(tx, guest, video, { position: 600, duration: 600, finished: true });
      expect(await listProgress(tx, guest)).toEqual({ [video]: { position: 600, duration: 600, finished: true } });
      expect(await listProgress(tx, host)).toEqual({});
    });
  });
});
