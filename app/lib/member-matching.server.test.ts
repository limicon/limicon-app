import { afterEach, describe, expect, test, vi } from "vitest";

import type { Db } from "./db.server";
import { findMyMatches, matchChanges, savedMatchesForToday } from "./member-matching.server";
import { saveOwnSettings, saveProfile, getOwnSettings } from "./profiles.server";
import type { ProfileEdit } from "./profile-form";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function member(tx: Db, edit: Partial<ProfileEdit>) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`insert into public.tickets (profile_id, edition_id, status) select ${user!.id}, id, 'paid' from public.editions order by year desc limit 1`;
  await saveProfile(tx, user!.id, {
    firstName: "A", lastName: "Member", avatarKey: null, headline: null, bio: null, location: null, businessName: null, titles: [],
    showEmail: false, showRsvps: false, showActivity: true, musicKey: null, background: null, links: [], skills: [], interests: [], projects: [],
    ...edit,
  });
  return user!.id;
}

/**
 * A stand-in for Workers AI. Profiles with this test's made-up words point their own ways and
 * everyone else (the local database holds other members) a third, so they're 0% alike.
 */
function fakeWorkersAi() {
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (url: unknown, init: RequestInit) => {
    expect(String(url)).toContain("/ai/run/@cf/qwen/qwen3-embedding-0.6b");
    const { text } = JSON.parse(String(init.body)) as { text: string[] };
    sent.push(...text);
    const data = text.map((t) => {
      const v = new Array<number>(1024).fill(0);
      if (/zqfarm/i.test(t)) v[0] = 1, v[1] = /zqsoil/i.test(t) ? 0.2 : 0;
      else if (/zqsoftware/i.test(t)) v[1] = 1;
      else v[2] = 1;
      return v;
    });
    return Response.json({ result: { data, shape: [data.length, 1024] }, success: true });
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

const keys = { workersAiToken: "token", anthropicApiKey: null };
const ZONE = "UTC";

/** Moves the member's saved matches to yesterday, as if a day had passed. */
async function newDay(tx: Db, profileId: string) {
  await tx`update public.member_match_results set day = day - 1 where profile_id = ${profileId}`;
}

describe("My matches", () => {
  test("ranks the most and least alike, embeds only changed profiles, and leaves out members who opted out", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sent = fakeWorkersAi();
      const me = await member(tx, { headline: "Regenerative zqfarming" });
      const soil = await member(tx, { headline: "Zqsoil health and zqfarming" });
      const coder = await member(tx, { headline: "Zqsoftware for cooperatives" });
      const private_ = await member(tx, { headline: "Private zqfarming person" });
      await saveOwnSettings(tx, private_, { ...(await getOwnSettings(tx, private_))!, aiIntegration: "private" });

      const result = await findMyMatches(tx, me, keys, ZONE);
      if (result.status !== "ok") throw new Error(result.status);
      expect(result.most[0]).toMatchObject({ id: soil, miles: null, reason: null });
      expect(result.most[0]!.percent).toBeGreaterThan(95);
      expect([...result.most, ...result.least].some((m) => m.id === private_ || m.id === me)).toBe(false);
      expect(sent.some((t) => t.includes("Private"))).toBe(false);

      // A new day with nothing changed embeds nothing again; a changed profile is embedded.
      sent.length = 0;
      await newDay(tx, me);
      await findMyMatches(tx, me, keys, ZONE);
      expect(sent).toEqual([]);
      await tx`update public.profiles set headline = 'Zqsoftware and zqfarming' where id = ${coder}`;
      await newDay(tx, me);
      await findMyMatches(tx, me, keys, ZONE);
      expect(sent).toEqual(["Zqsoftware and zqfarming"]);

      // Choosing no AI deletes the member's vector and saved matches, and stops their own matches.
      await saveOwnSettings(tx, me, { ...(await getOwnSettings(tx, me))!, aiIntegration: "none" });
      expect(await tx`select 1 from public.profile_matching where profile_id = ${me}`).toHaveLength(0);
      expect(await tx`select 1 from public.member_match_results where profile_id = ${me}`).toHaveLength(0);
      expect(await findMyMatches(tx, me, keys, ZONE)).toEqual({ status: "opted-out" });
    });
  });

  test("runs once a day, and again the same day when the member edits their profile", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sent = fakeWorkersAi();
      const me = await member(tx, { headline: "Regenerative zqfarming" });
      const soil = await member(tx, { firstName: "Sol", headline: "Zqsoil health and zqfarming" });
      expect(await savedMatchesForToday(tx, me, ZONE)).toBeNull();
      const first = await findMyMatches(tx, me, keys, ZONE);
      if (first.status !== "ok") throw new Error(first.status);
      expect(await savedMatchesForToday(tx, me, ZONE)).toEqual(first);

      // The same day, a changed profile isn't embedded, since nothing runs, but the saved result
      // shows the member's new name.
      sent.length = 0;
      await tx`update public.profiles set headline = 'Zqsoil and zqfarming', first_name = 'Solveig' where id = ${soil}`;
      const again = await findMyMatches(tx, me, keys, ZONE);
      if (again.status !== "ok") throw new Error(again.status);
      expect(sent).toEqual([]);
      expect(again.most.find((m) => m.id === soil)?.name).toMatch(/^Solveig/);

      // A member who leaves the directory drops out of the saved result.
      await tx`update public.profiles set show_in_directory = false where id = ${soil}`;
      expect((await savedMatchesForToday(tx, me, ZONE))?.most.some((m) => m.id === soil)).toBe(false);
      await tx`update public.profiles set show_in_directory = true where id = ${soil}`;

      // Editing their own profile runs matching again, which embeds what changed.
      await tx`update public.profiles set headline = 'Regenerative zqfarming and zqsoil' where id = ${me}`;
      expect(await savedMatchesForToday(tx, me, ZONE)).toBeNull();
      await findMyMatches(tx, me, keys, ZONE);
      expect(sent.sort()).toEqual(["Regenerative zqfarming and zqsoil", "Zqsoil and zqfarming"]);
    });
  });

  test("doesn't save a run whose sentences failed, so the next opening tries again", async () => {
    await inRolledBackTransaction(async (tx) => {
      fakeWorkersAi();
      const me = await member(tx, { headline: "Regenerative zqfarming" });
      await member(tx, { headline: "Zqsoil health and zqfarming" });
      // A bad key makes Claude fail; matches still show, without sentences.
      const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
      const fetchStub = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: unknown, init: RequestInit) =>
        String(url).includes("anthropic") ? new Response("{}", { status: 401 }) : fetchStub(url as string, init),
      );
      const result = await findMyMatches(tx, me, { ...keys, anthropicApiKey: "bad" }, ZONE);
      quiet.mockRestore();
      expect(result.status).toBe("ok");
      expect(await savedMatchesForToday(tx, me, ZONE)).toBeNull();
    });
  });

  test("says why there are no matches", async () => {
    await inRolledBackTransaction(async (tx) => {
      fakeWorkersAi();
      const empty = await member(tx, { location: "London" });
      expect(await findMyMatches(tx, empty, keys, ZONE)).toEqual({ status: "empty-profile" });
      const me = await member(tx, { headline: "Zqfarming" });
      expect(await findMyMatches(tx, me, { ...keys, workersAiToken: null }, ZONE)).toEqual({ status: "unavailable" });
      vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
      const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await findMyMatches(tx, me, keys, ZONE)).toEqual({ status: "unavailable" });
      quiet.mockRestore();
    });
  });
});

describe("the dashboard's check for changed matches", () => {
  test("says who is new since My matches was last opened, but not on a day it has been, and saves nothing", async () => {
    await inRolledBackTransaction(async (tx) => {
      fakeWorkersAi();
      const me = await member(tx, { headline: "Regenerative zqfarming" });
      await member(tx, { headline: "Zqsoil health and zqfarming" });
      const check = () => matchChanges(tx, me, "token", ZONE);
      expect(await check()).toEqual({ status: "never-opened" });
      await findMyMatches(tx, me, keys, ZONE);
      await newDay(tx, me);
      expect(await check()).toEqual({ status: "same" });

      await member(tx, { firstName: "Nova", headline: "Zqfarming with neighbors" });
      const changed = await check();
      if (changed.status !== "changed") throw new Error(changed.status);
      expect(changed.topNew).toContain("Nova Member");
      expect(await savedMatchesForToday(tx, me, ZONE)).toBeNull();

      // Once My matches has been opened today, it shows the same people until tomorrow.
      await findMyMatches(tx, me, keys, ZONE);
      await member(tx, { firstName: "Late", headline: "Zqfarming too" });
      expect(await check()).toEqual({ status: "same" });

      await saveOwnSettings(tx, me, { ...(await getOwnSettings(tx, me))!, aiIntegration: "none" });
      expect(await check()).toEqual({ status: "opted-out" });
    });
  });
});
