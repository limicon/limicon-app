import { afterEach, describe, expect, test, vi } from "vitest";

import type { Db } from "./db.server";
import { findMyMatches } from "./member-matching.server";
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

describe("My matches", () => {
  test("ranks the most and least alike, embeds only changed profiles, and leaves out members who opted out", async () => {
    await inRolledBackTransaction(async (tx) => {
      const sent = fakeWorkersAi();
      const me = await member(tx, { headline: "Regenerative zqfarming" });
      const soil = await member(tx, { headline: "Zqsoil health and zqfarming" });
      const coder = await member(tx, { headline: "Zqsoftware for cooperatives" });
      const private_ = await member(tx, { headline: "Private zqfarming person" });
      await saveOwnSettings(tx, private_, { ...(await getOwnSettings(tx, private_))!, aiIntegration: "private" });

      const result = await findMyMatches(tx, me, keys);
      if (result.status !== "ok") throw new Error(result.status);
      expect(result.most[0]).toMatchObject({ id: soil, miles: null, reason: null });
      expect(result.most[0]!.percent).toBeGreaterThan(95);
      expect([...result.most, ...result.least].some((m) => m.id === private_ || m.id === me)).toBe(false);
      expect(sent.some((t) => t.includes("Private"))).toBe(false);

      // Nothing changed, so nothing is embedded again; a changed profile is.
      sent.length = 0;
      await findMyMatches(tx, me, keys);
      expect(sent).toEqual([]);
      await tx`update public.profiles set headline = 'Zqsoftware and zqfarming' where id = ${coder}`;
      await findMyMatches(tx, me, keys);
      expect(sent).toEqual(["Zqsoftware and zqfarming"]);

      // Choosing no AI deletes the member's vector and stops their own matches.
      await saveOwnSettings(tx, me, { ...(await getOwnSettings(tx, me))!, aiIntegration: "none" });
      expect(await tx`select 1 from public.profile_matching where profile_id = ${me}`).toHaveLength(0);
      expect(await findMyMatches(tx, me, keys)).toEqual({ status: "opted-out" });
    });
  });

  test("says why there are no matches", async () => {
    await inRolledBackTransaction(async (tx) => {
      fakeWorkersAi();
      const empty = await member(tx, { location: "London" });
      expect(await findMyMatches(tx, empty, keys)).toEqual({ status: "empty-profile" });
      const me = await member(tx, { headline: "Zqfarming" });
      expect(await findMyMatches(tx, me, { ...keys, workersAiToken: null })).toEqual({ status: "unavailable" });
      vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
      const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await findMyMatches(tx, me, keys)).toEqual({ status: "unavailable" });
      quiet.mockRestore();
    });
  });
});
