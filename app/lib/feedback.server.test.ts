import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import type { HostFeedback } from "./feedback";
import {
  countFeedback,
  countSubmissions,
  getDraft,
  getHarvest,
  getHostFeedback,
  getSessionContent,
  listFeedback,
  listSubmissions,
  saveDraft,
  saveHarvest,
  saveHostFeedback,
  saveSessionContent,
} from "./feedback.server";
import type { SessionContent } from "./session-content";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`f-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

async function edition(tx: Db) {
  const [row] = await tx<{ id: number }[]>`
    insert into public.editions (year) values (2097)
    on conflict (year) do update set year = excluded.year
    returning id
  `;
  return row!.id;
}

async function session(tx: Db, editionId: number, opts: { ended?: boolean; published?: boolean } = {}) {
  const startsAt = opts.ended === false ? "2099-03-17T12:00:00Z" : "2001-01-01T12:00:00Z";
  const [row] = await tx<{ id: string }[]>`
    insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published)
    values (${editionId}, 'Feedback test', '{dialog}', ${startsAt},
            ${startsAt}::timestamptz + interval '1 hour', 'UTC', ${opts.published ?? true})
    returning id
  `;
  return row!.id;
}

const answers: HostFeedback = {
  participantCount: 8,
  experience: ["fun"],
  experienceOther: null,
  howItWent: "Well",
  organizerFeedback: null,
  hadTensions: false,
  tensions: [],
  tensionsOther: null,
  tensionsDescription: null,
  wantsSupport: null,
  voiceNoteKey: "voice/3f2a0000-0000-4000-8000-000000000001.webm",
};

describe("session feedback", () => {
  test("hosts owe host feedback and registered members owe a harvest, once a session ends", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const [host, guest, waitlisted] = [await account(tx), await account(tx), await account(tx)];
      const [ended, upcoming, draft] = [
        await session(tx, editionId),
        await session(tx, editionId, { ended: false }),
        await session(tx, editionId, { published: false }),
      ];
      for (const id of [ended, upcoming, draft]) {
        await tx`insert into public.session_hosts (session_id, profile_id, role) values (${id}, ${host}, 'host')`;
        await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${guest}, 'registered')`;
        await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${waitlisted}, 'waitlisted')`;
      }

      const none = { sessions: 0, pending: 0 };
      expect(await countFeedback(tx, host, editionId)).toEqual({ host: { sessions: 1, pending: 1 }, harvest: none, content: { sessions: 1, pending: 1 } });
      expect(await countFeedback(tx, guest, editionId)).toEqual({ host: none, harvest: { sessions: 1, pending: 1 }, content: none });
      // Members who didn't RSVP may still harvest the session, without a badge.
      expect(await countFeedback(tx, waitlisted, editionId)).toEqual({ host: none, harvest: { sessions: 1, pending: 0 }, content: none });
      expect((await listFeedback(tx, "host", host, editionId)).map((s) => s.sessionId)).toEqual([ended]);
      expect((await listFeedback(tx, "harvest", guest, editionId)).map((s) => s.sessionId)).toEqual([ended]);
      expect(await listFeedback(tx, "harvest", waitlisted, editionId)).toEqual([]);
    });
  });

  test("saving clears the count, keeps the record, and replaces earlier answers", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const [host, guest] = [await account(tx), await account(tx)];
      const id = await session(tx, editionId);
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${id}, ${host}, 'host')`;
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${guest}, 'registered')`;

      expect(await saveHostFeedback(tx, host, editionId, id, answers)).toBe(true);
      expect(await saveHostFeedback(tx, host, editionId, id, { ...answers, howItWent: "Even better" })).toBe(true);
      expect(await getHostFeedback(tx, host, id)).toMatchObject({ ...answers, howItWent: "Even better" });
      expect(await countFeedback(tx, host, editionId)).toMatchObject({ host: { sessions: 1, pending: 0 } });

      const harvest = { takeaway: "A lot", feedBack: null, attractedRepelled: null, oneWord: "Alive", voiceNoteKey: "voice/3f2a0000-0000-4000-8000-000000000000.webm" };
      expect(await saveHarvest(tx, guest, editionId, id, harvest)).toBe(true);
      expect(await getHarvest(tx, guest, id)).toMatchObject(harvest);
      expect(await countFeedback(tx, guest, editionId)).toMatchObject({ harvest: { sessions: 1, pending: 0 } });
    });
  });

  test("a member who didn't RSVP can harvest a session, and then finds it on their list", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const member = await account(tx);
      const id = await session(tx, editionId);
      expect(await saveHarvest(tx, member, editionId, id, { takeaway: "x", feedBack: null, attractedRepelled: null, oneWord: null, voiceNoteKey: null })).toBe(true);
      expect((await listFeedback(tx, "harvest", member, editionId)).map((s) => s.sessionId)).toEqual([id]);
    });
  });

  test("a draft keeps its form counted until it's submitted, which deletes the draft", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const [host, other] = [await account(tx), await account(tx)];
      const id = await session(tx, editionId);
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${id}, ${host}, 'host')`;
      const unfinished = { ...answers, experience: [], hadTensions: null };

      expect(await saveDraft(tx, "host", host, editionId, id, unfinished)).toBe("saved");
      expect(await saveDraft(tx, "host", host, editionId, id, { ...unfinished, howItWent: "Still writing" })).toBe("saved");
      expect(await getDraft(tx, "host", host, id)).toEqual({ ...unfinished, howItWent: "Still writing" });
      expect(await getDraft(tx, "host", other, id)).toBeNull();
      expect(await getHostFeedback(tx, host, id)).toBeNull();
      expect(await countFeedback(tx, host, editionId)).toMatchObject({ host: { pending: 1 } });
      expect(await listFeedback(tx, "host", host, editionId)).toMatchObject([{ sessionId: id, draft: true, submittedAt: null }]);

      expect(await saveHostFeedback(tx, host, editionId, id, answers)).toBe(true);
      expect(await getDraft(tx, "host", host, id)).toBeNull();
      expect(await countFeedback(tx, host, editionId)).toMatchObject({ host: { pending: 0 } });
      expect(await listFeedback(tx, "host", host, editionId)).toMatchObject([{ sessionId: id, draft: false }]);
      // A tab left open can't turn it back into a draft.
      expect(await saveDraft(tx, "host", host, editionId, id, unfinished)).toBe("submitted");
      expect(await getDraft(tx, "host", host, id)).toBeNull();
    });
  });

  test("a harvest draft without an RSVP moves to the member's forms and counts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const member = await account(tx);
      const id = await session(tx, editionId);
      const harvest = { takeaway: "So far", feedBack: null, attractedRepelled: null, oneWord: null, voiceNoteKey: null };
      expect(await saveDraft(tx, "harvest", member, editionId, id, harvest)).toBe("saved");
      expect(await listFeedback(tx, "harvest", member, editionId)).toMatchObject([{ sessionId: id, draft: true }]);
      expect(await countFeedback(tx, member, editionId)).toMatchObject({ harvest: { pending: 1 } });
      expect(await saveHarvest(tx, member, editionId, id, harvest)).toBe(true);
      expect(await getDraft(tx, "harvest", member, id)).toBeNull();
      expect(await countFeedback(tx, member, editionId)).toMatchObject({ harvest: { pending: 0 } });
      // Only hosts may draft host feedback.
      expect(await saveDraft(tx, "host", member, editionId, id, { ...answers })).toBe("not-found");
    });
  });

  test("the archive never logs drafts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const triggers = await tx`
        select tgname from pg_trigger where tgrelid = 'public.feedback_drafts'::regclass and not tgisinternal
      `;
      expect(triggers).toHaveLength(0);
    });
  });

  test("refuses answers from anyone who may not send the form", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const [host, stranger] = [await account(tx), await account(tx)];
      const [ended, upcoming] = [await session(tx, editionId), await session(tx, editionId, { ended: false })];
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${upcoming}, ${host}, 'host')`;

      expect(await saveHostFeedback(tx, stranger, editionId, ended, answers)).toBe(false);
      expect(await saveHostFeedback(tx, host, editionId, upcoming, answers)).toBe(false);
      expect(await saveHarvest(tx, stranger, editionId, upcoming, { takeaway: "x", feedBack: null, attractedRepelled: null, oneWord: null, voiceNoteKey: null })).toBe(false);
      // Hosts give host feedback on their own sessions, not a harvest.
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${ended}, ${host}, 'host')`;
      expect(await saveHarvest(tx, host, editionId, ended, { takeaway: "x", feedBack: null, attractedRepelled: null, oneWord: null, voiceNoteKey: null })).toBe(false);
      expect(await saveHostFeedback(tx, host, editionId, "not-a-uuid", answers)).toBe(false);
    });
  });

  test("hosts share session content, and only hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const [host, guest] = [await account(tx), await account(tx)];
      const id = await session(tx, editionId);
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${id}, ${host}, 'host')`;
      const content: SessionContent = {
        files: [{ key: "content/3f2a0000-0000-4000-8000-000000000001.pdf", name: "Slides.pdf", size: 1200 }],
        recordingLink: "https://zoom.us/rec/share/abc",
        recordingFiles: [{ key: "content/3f2a0000-0000-4000-8000-000000000002.mp4", name: "Recording.mp4", size: 99, role: "video" }],
      };

      expect(await saveDraft(tx, "content", host, editionId, id, content)).toBe("saved");
      expect(await countFeedback(tx, host, editionId)).toMatchObject({ content: { sessions: 1, pending: 1 } });
      expect(await saveSessionContent(tx, host, editionId, id, content)).toBe(true);
      expect(await getDraft(tx, "content", host, id)).toBeNull();
      expect(await getSessionContent(tx, host, id)).toMatchObject(content);
      expect(await countFeedback(tx, host, editionId)).toMatchObject({ content: { sessions: 1, pending: 0 } });
      expect(await listFeedback(tx, "content", host, editionId)).toMatchObject([{ sessionId: id, draft: false }]);
      expect(await saveSessionContent(tx, guest, editionId, id, content)).toBe(false);
    });
  });

  test("admins list every form sent for the edition's sessions, with who sent it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await edition(tx);
      const [host, guest] = [await account(tx), await account(tx)];
      await tx`update public.profiles set first_name = 'Ada', last_name = 'Host' where id = ${host}`;
      const id = await session(tx, editionId);
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${id}, ${host}, 'host')`;
      const before = await countSubmissions(tx, editionId);
      expect(await saveHostFeedback(tx, host, editionId, id, { ...answers, hadTensions: true, tensions: ["conflicts"], tensionsDescription: "Talking over", wantsSupport: false })).toBe(true);
      expect(await saveHarvest(tx, guest, editionId, id, { takeaway: "Listen", feedBack: null, attractedRepelled: null, oneWord: "Warm", voiceNoteKey: null })).toBe(true);

      expect(await countSubmissions(tx, editionId)).toEqual({ host: before.host + 1, harvest: before.harvest + 1, content: before.content });
      const hosts = (await listSubmissions(tx, "host", editionId)).filter((s) => s.sessionId === id);
      expect(hosts).toMatchObject([{ title: "Feedback test", name: "Ada Host", host: { participantCount: 8, tensions: ["conflicts"], added: [] }, harvest: null }]);
      const harvests = (await listSubmissions(tx, "harvest", editionId)).filter((s) => s.sessionId === id);
      expect(harvests).toMatchObject([{ name: null, harvest: { oneWord: "Warm" }, host: null, content: null }]);
      expect(harvests[0]!.email).toMatch(/@example\.org$/);
      expect((await listSubmissions(tx, "content", editionId)).filter((s) => s.sessionId === id)).toEqual([]);
    });
  });
});
