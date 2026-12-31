import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import type { ProfileBackground } from "./profile-background";
import type { ProfileEdit } from "./profile-form";
import { aiLevelOf, getOwnProfile, getOwnSettings, getProfileForEdit, getProfileView, isProfileMusic, listDirectory, listMatchCandidates, listMatchingProfiles, listProfileRsvps, listRecentActivity, saveOwnSettings, saveProfile, setOwnExperience } from "./profiles.server";
import { plainToRichText } from "./rich-text";
import { addComment, createPost } from "./updates.server";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

/** An account; with `ticket`, a holder of a ticket for the current edition. */
async function account(tx: Db, ticket = true) {
  const [user] = await tx<{ id: string; email: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id, email
  `;
  if (ticket) {
    await tx`
      insert into public.tickets (profile_id, edition_id, status)
      select ${user!.id}, id, 'paid' from public.editions order by year desc limit 1
    `;
  }
  return user!;
}

const edit = (overrides: Partial<ProfileEdit> = {}): ProfileEdit => ({
  firstName: "Ada", lastName: "Lovelace", avatarKey: null, headline: "Weaving numbers", bio: "I wrote the first program.\n\nAnd notes.", location: "London",
  businessName: null, titles: ["Analyst"], showEmail: false, showRsvps: false, showActivity: true, musicKey: null, background: null,
  links: [{ platform: "website", value: "ada.example" }, { platform: "instagram", value: "@ada" }],
  skills: ["Maths", "Poetry"], interests: ["Looms"],
  projects: [{ keywords: "Analytical engine, notes", description: "The first program.", link: "https://ada.example/engine" }],
  ...overrides,
});

describe("profiles", () => {
  test("keeps how a member experiences the Members area, unset until they choose", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      expect((await getOwnProfile(tx, ada.id))?.experience).toBeNull();
      await setOwnExperience(tx, ada.id, "dreamy");
      expect((await getOwnProfile(tx, ada.id))?.experience).toBe("dreamy");
    });
  });

  test("saves a profile and shows it to members, with the email only when chosen", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      await saveProfile(tx, ada.id, edit());
      expect(await getProfileForEdit(tx, ada.id)).toEqual(edit());

      const view = await getProfileView(tx, ada.id);
      expect(view).toMatchObject({
        name: "Ada Lovelace", headline: "Weaving numbers", bio: "I wrote the first program.\n\nAnd notes.", email: null, titles: ["Analyst"],
        skills: [{ keyword: "Maths", key: "maths" }, { keyword: "Poetry", key: "poetry" }],
        interests: [{ keyword: "Looms", key: "looms" }],
      });

      await saveProfile(tx, ada.id, edit({ showEmail: true, links: [], projects: [] }));
      expect(await getProfileView(tx, ada.id)).toMatchObject({ email: ada.email, links: [], projects: [] });
    });
  });

  test("shows only current members' profiles", async () => {
    await inRolledBackTransaction(async (tx) => {
      const visitor = await account(tx, false);
      expect(await getProfileView(tx, visitor.id)).toBeNull();
      expect(await getProfileView(tx, "not-an-id")).toBeNull();

      const gone = await account(tx);
      await tx`update public.profiles set deactivated_at = now() where id = ${gone.id}`;
      expect(await getProfileView(tx, gone.id)).toBeNull();
    });
  });

  test("the directory finds members by shared keyword and leaves out those who opt out", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      const grace = await account(tx);
      const hidden = await account(tx);
      await saveProfile(tx, ada.id, edit());
      await saveProfile(tx, grace.id, edit({ firstName: "Grace", lastName: "Hopper", skills: ["maths"], interests: [], projects: [] }));
      await saveProfile(tx, hidden.id, edit({ firstName: "Hidden" }));
      await saveOwnSettings(tx, hidden.id, { showEmail: false, showRsvps: false, showActivity: true, allowMessages: true, showInDirectory: false, countVisits: true, aiIntegration: "full", emailNotifications: true, emailNotify: ["update_post"], phoneNotify: [] });

      const ids = (entries: { id: string }[]) => entries.map((e) => e.id).filter((id) => [ada.id, grace.id, hidden.id].includes(id));
      expect(ids(await listDirectory(tx, { keyword: "MATHS" }))).toEqual([ada.id, grace.id]);
      expect(ids(await listDirectory(tx, { keyword: "analytical engine" }))).toEqual([ada.id]);
      // Exact words: whole words only, every one of them, anywhere on the profile.
      expect(ids(await listDirectory(tx, { words: "Hopper" }))).toEqual([grace.id]);
      expect(ids(await listDirectory(tx, { words: "hop" }))).toEqual([]);
      expect(ids(await listDirectory(tx, { words: "Lovelace program," }))).toEqual([ada.id]);
      expect(ids(await listDirectory(tx, { words: "grace poetry" }))).toEqual([]);
      expect(ids(await listDirectory(tx, { words: "100%" }))).toEqual([]);

      const candidates = await listMatchCandidates(tx, ada.id);
      expect(candidates.some((c) => c.id === ada.id || c.id === hidden.id)).toBe(false);
      expect(candidates.find((c) => c.id === grace.id)).toMatchObject({ name: "Grace Hopper", skills: ["maths"], interests: [], projects: [] });

      // Below full AI integration, a member is out of AI search and matching, but not out of exact words.
      await tx`insert into public.profile_matching (profile_id, source_hash, embedding) values (${grace.id}, 'x', array_fill(0.1, array[1024])::extensions.vector)`;
      const settings = (await getOwnSettings(tx, grace.id))!;
      expect(settings.aiIntegration).toBe("full");
      await saveOwnSettings(tx, grace.id, { ...settings, aiIntegration: "private" });
      expect(await aiLevelOf(tx, grace.id)).toBe("private");
      expect(await tx`select 1 from public.profile_matching where profile_id = ${grace.id}`).toHaveLength(0);
      expect((await listMatchCandidates(tx, ada.id)).some((c) => c.id === grace.id)).toBe(false);
      expect((await listMatchingProfiles(tx, grace.id)).some((c) => c.id === grace.id)).toBe(false);
      expect(ids(await listDirectory(tx, { words: "Hopper", readByAi: false }))).toEqual([grace.id]);
      expect(ids(await listDirectory(tx, { words: "Hopper", readByAi: true }))).toEqual([]);
      await saveOwnSettings(tx, grace.id, { ...settings, aiIntegration: "none" });
      expect((await getOwnSettings(tx, grace.id))?.aiIntegration).toBe("none");
    });
  });

  test("lists RSVPs only when the member shows them: places at published sessions, upcoming first", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      const session = async (title: string, hoursAway: number, opts: { published?: boolean } = {}) => {
        const startsAt = new Date(Date.now() + hoursAway * 3_600_000);
        const [row] = await tx<{ id: string }[]>`
          insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published)
          select id, ${title}, '{dialog}', ${startsAt},
                 ${startsAt}::timestamptz + interval '1 hour', 'UTC', ${opts.published ?? true}
          from public.editions order by year desc limit 1
          returning id
        `;
        await tx`
          insert into public.session_rsvps (session_id, profile_id, status)
          values (${row!.id}, ${ada.id}, 'registered')
        `;
      };
      await session("Long ago", -48);
      await session("Later", 48);
      await session("Yesterday", -24);
      await session("Soon", 24);
      await session("Taken off", 24, { published: false });

      // Off by default, even before the member has saved their profile.
      expect((await getProfileView(tx, ada.id))?.showRsvps).toBe(false);
      expect(await listProfileRsvps(tx, ada.id)).toEqual([]);

      await saveProfile(tx, ada.id, edit({ showRsvps: true }));
      expect((await getProfileView(tx, ada.id))?.showRsvps).toBe(true);
      expect((await listProfileRsvps(tx, ada.id)).map((r) => [r.title, r.past])).toEqual([
        ["Soon", false], ["Later", false], ["Yesterday", true], ["Long ago", true],
      ]);

      await saveOwnSettings(tx, ada.id, { showEmail: false, showRsvps: false, showActivity: true, allowMessages: true, showInDirectory: true, countVisits: true, aiIntegration: "full", emailNotifications: true, emailNotify: [], phoneNotify: [] });
      expect(await listProfileRsvps(tx, ada.id)).toEqual([]);
    });
  });

  test("recent activity lists posts and comments, newest first", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      const postId = await createPost(tx, { authorId: ada.id, title: "Hello", body: plainToRichText("Hi"), template: null });
      await tx`update public.update_posts set created_at = now() - interval '1 hour' where id = ${postId}`;
      await addComment(tx, { postId, userId: ada.id, body: "And welcome" });

      expect(await listRecentActivity(tx, ada.id)).toMatchObject([
        { kind: "comment", postId, postTitle: "Hello", excerpt: "And welcome" },
        { kind: "post", postId, postTitle: "Hello", excerpt: null },
      ]);

      // Shown until the member hides it, in the editor or in Settings.
      await saveProfile(tx, ada.id, edit({ showActivity: false }));
      expect((await getProfileView(tx, ada.id))?.showActivity).toBe(false);
      expect(await listRecentActivity(tx, ada.id)).toEqual([]);
      const settings = (await getOwnSettings(tx, ada.id))!;
      expect(settings.showActivity).toBe(false);
      await saveOwnSettings(tx, ada.id, { ...settings, showActivity: true });
      expect(await listRecentActivity(tx, ada.id)).toHaveLength(2);
    });
  });

  test("saves a background photo, solid color or gradient, one at a time", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      const photoKey = `${crypto.randomUUID()}.jpg`;
      const backgrounds: ProfileBackground[] = [{ photoKey, position: { x: 10, y: 90 } }, { colors: ["#15383f"] }, { colors: ["#8e2a6b", "#b3361e"] }, null];
      for (const background of backgrounds) {
        await saveProfile(tx, ada.id, edit({ background }));
        expect((await getProfileView(tx, ada.id))?.background).toEqual(background);
        expect((await getProfileForEdit(tx, ada.id))?.background).toEqual(background);
      }
      await expect(tx`update public.profiles set background_photo_key = ${photoKey}, background_colors = ${["#15383f"]} where id = ${ada.id}`).rejects.toThrow();
    });
  });

  test("the directory sorts by who joined last, and by whose profile changed last, not their settings", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [ada, grace] = [await account(tx), await account(tx)];
      await saveProfile(tx, ada.id, edit({ firstName: "Ada" }));
      await saveProfile(tx, grace.id, edit({ firstName: "Grace" }));
      await tx`update public.tickets set created_at = now() + interval '1 hour' where profile_id = ${grace.id}`;
      await tx`update public.profiles set profile_edited_at = now() + interval '1 hour' where id = ${ada.id}`;
      const order = async (sort: "name" | "joined" | "updated") =>
        (await listDirectory(tx, { sort })).map((m) => m.id).filter((id) => id === ada.id || id === grace.id);
      expect(await order("name")).toEqual([ada.id, grace.id]);
      expect(await order("joined")).toEqual([grace.id, ada.id]);
      expect(await order("updated")).toEqual([ada.id, grace.id]);

      const editedAt = async () => (await tx<{ at: Date }[]>`select profile_edited_at as at from public.profiles where id = ${ada.id}`)[0]!.at;
      const before = await editedAt();
      await saveOwnSettings(tx, ada.id, { ...(await getOwnSettings(tx, ada.id))!, showRsvps: true });
      expect(await editedAt()).toEqual(before);
    });
  });

  test("a song plays for members only while it's on a current member's profile", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx);
      const musicKey = `music/${crypto.randomUUID()}.mp3`;
      expect(await isProfileMusic(tx, musicKey)).toBe(false);

      await saveProfile(tx, ada.id, edit({ musicKey }));
      expect((await getProfileView(tx, ada.id))?.musicKey).toBe(musicKey);
      expect(await isProfileMusic(tx, musicKey)).toBe(true);

      await tx`update public.profiles set deactivated_at = now() where id = ${ada.id}`;
      expect(await isProfileMusic(tx, musicKey)).toBe(false);
      await tx`update public.profiles set deactivated_at = null where id = ${ada.id}`;

      await saveProfile(tx, ada.id, edit());
      expect(await isProfileMusic(tx, musicKey)).toBe(false);
    });
  });
});
