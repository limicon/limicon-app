import { describe, expect, test } from "vitest";

import {
  addCommunityComment,
  countUnseenNotifications,
  createCommunityPost,
  deleteCommunityComment,
  deleteCommunityPost,
  editCommunityComment,
  editCommunityPost,
  findMentionable,
  listCommunityPhotos,
  listCommunityPosts,
  listNotifications,
  listReactors,
  markNotificationsRead,
  markNotificationsSeen,
  resolveMentions,
  setReaction,
} from "./community.server";
import type { Db } from "./db.server";
import { listRecentActivity } from "./profiles.server";
import type { RichDoc } from "./rich-text";
import { connectTestDb } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, firstName: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${firstName} where id = ${user!.id}`;
  return user!.id;
}

const post = (tx: Db, authorId: string, body: string) => createCommunityPost(tx, { authorId, body, imageKey: null });

describe("community", () => {
  test("lists posts newest first with reactions and comments, and pages to older ones", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const older = await post(tx, ada, "Older");
      await tx`update public.community_posts set created_at = now() + interval '1 day' where id = ${older}`;
      const newer = await post(tx, ada, "Newer");
      await tx`update public.community_posts set created_at = now() + interval '2 days' where id = ${newer}`;
      await setReaction(tx, { target: "post", id: newer, userId: grace, reaction: "👍" });
      await setReaction(tx, { target: "post", id: newer, userId: grace, reaction: "👍" });
      await addCommunityComment(tx, { postId: newer, userId: grace, body: "Lovely" });

      const [first, second] = await listCommunityPosts(tx, grace, { limit: 2 });
      expect(first).toMatchObject({ id: newer, authorName: "Ada", reactions: { counts: [{ emoji: "👍", count: 1 }], mine: "👍" }, comments: [{ authorName: "Grace", body: "Lovely" }] });
      expect(second).toMatchObject({ id: older, reactions: { counts: [], mine: null }, comments: [] });
      const [paged] = await listCommunityPosts(tx, grace, { before: first!.createdAt, limit: 1 });
      expect(paged!.id).toBe(older);
      expect((await listCommunityPosts(tx, grace, { postId: older })).map((p) => p.id)).toEqual([older]);
    });
  });

  test("search finds posts by their text, comments or author", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Adaline");
      const grace = await account(tx, "Grace");
      const garden = await post(tx, ada, "Who wants to start a seed library?");
      const other = await post(tx, grace, "Morning walk");
      await addCommunityComment(tx, { postId: other, userId: ada, body: "Saw a heron by the creek" });
      const ids = async (query: string) => (await listCommunityPosts(tx, ada, { query, limit: 500 })).map((p) => p.id).filter((id) => [garden, other].includes(id));

      expect(await ids("SEED")).toEqual([garden]);
      expect(await ids("heron")).toEqual([other]);
      expect(await ids("adaline")).toEqual([garden]);
      expect(await ids("50%")).toEqual([]);
    });
  });

  test("members change only their own posts; moderators may delete anyone's", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const postId = await post(tx, ada, "First");
      expect(await editCommunityPost(tx, { postId, userId: grace, body: "Hacked" })).toBe(false);
      expect(await editCommunityPost(tx, { postId, userId: ada, body: "First, edited" })).toBe(true);
      await addCommunityComment(tx, { postId, userId: ada, body: "Me again" });
      const [comment] = (await listCommunityPosts(tx, ada, { postId }))[0]!.comments;
      expect(await deleteCommunityComment(tx, { commentId: comment!.id, userId: grace, moderator: false })).toBe(false);
      expect(await deleteCommunityPost(tx, { postId, userId: grace, moderator: false })).toBe(false);
      expect(await deleteCommunityPost(tx, { postId, userId: grace, moderator: true })).toBe(true);
    });
  });

  test("sorts by the latest post or comment, not likes or edits, or by newest post, and pages in that order", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const older = await post(tx, ada, "Older");
      const newer = await post(tx, ada, "Newer");
      // In the future, so posts already in the local database come after these.
      await tx`update public.community_posts set created_at = now() + interval '1 day' where id = ${older}`;
      await tx`update public.community_posts set created_at = now() + interval '2 days' where id = ${newer}`;
      const ids = async (options: Parameters<typeof listCommunityPosts>[2]) => (await listCommunityPosts(tx, ada, options)).map((p) => p.id);

      await setReaction(tx, { target: "post", id: older, userId: ada, reaction: "👍" });
      await editCommunityPost(tx, { postId: older, userId: ada, body: "Older, edited" });
      expect((await ids({})).slice(0, 2)).toEqual([newer, older]);

      const comment = await addCommunityComment(tx, { postId: older, userId: ada, body: "Back to this" });
      await tx`update public.community_comments set created_at = now() + interval '3 days' where id = ${comment}`;
      expect((await ids({})).slice(0, 2)).toEqual([older, newer]);
      expect((await ids({ sort: "newest" })).slice(0, 2)).toEqual([newer, older]);

      const [top] = await listCommunityPosts(tx, ada, { limit: 1 });
      const next = await ids({ before: top!.activeAt });
      expect(next[0]).toBe(newer);
      expect(next).not.toContain(older);
    });
  });

  test("keeps formatting and backgrounds, and counts a change to either as an edit", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const bold: RichDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi", marks: [{ type: "bold" }] }] }] };
      const postId = await createCommunityPost(tx, { authorId: ada, body: "Hi", doc: bold, background: "ocean", imageKey: null });
      const load = async () => (await listCommunityPosts(tx, ada, { postId }))[0]!;
      expect(await load()).toMatchObject({ body: "Hi", doc: bold, background: "ocean", editedAt: null });
      await editCommunityPost(tx, { postId, userId: ada, body: "Hi", doc: bold, background: "ocean" });
      expect((await load()).editedAt).toBeNull();
      await editCommunityPost(tx, { postId, userId: ada, body: "Hi", doc: bold, background: null });
      expect(await load()).toMatchObject({ background: null, editedAt: expect.any(Date) });

      const commentId = (await addCommunityComment(tx, { postId, userId: ada, body: "Hi", doc: bold }))!;
      await editCommunityComment(tx, { commentId, userId: ada, body: "Hi", doc: bold });
      expect((await load()).comments[0]!.versions).toEqual([]);
      await editCommunityComment(tx, { commentId, userId: ada, body: "Hi" });
      expect((await load()).comments[0]).toMatchObject({ doc: null, versions: [{ body: "Hi", doc: bold }] });

      const withPhoto = await createCommunityPost(tx, { authorId: ada, body: "Photo", imageKey: `${crypto.randomUUID()}.png` });
      await editCommunityPost(tx, { postId: withPhoto, userId: ada, body: "Photo", background: "ocean" });
      expect((await listCommunityPosts(tx, ada, { postId: withPhoto }))[0]).toMatchObject({ background: null, editedAt: null });
    });
  });

  test("comments notify the post's author; replies join one thread and notify the replied-to", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const alan = await account(tx, "Alan");
      const postId = await post(tx, ada, "Seed swap?");
      const first = await addCommunityComment(tx, { postId, userId: grace, body: "Yes!" });
      const reply = await addCommunityComment(tx, { postId, userId: alan, body: "@Grace me too", parentId: first, mentions: [{ id: grace, name: "Grace" }] });
      const last = await addCommunityComment(tx, { postId, userId: ada, body: "Great", parentId: reply });
      // now() is the same all through a transaction, so give the replies their order.
      await tx`update public.community_comments set created_at = now() + interval '1 minute' where id = ${last}`;

      const [loaded] = await listCommunityPosts(tx, ada, { postId });
      expect(loaded!.commentCount).toBe(3);
      expect(loaded!.comments).toHaveLength(1);
      expect(loaded!.comments[0]!.replies.map((r) => r.body)).toEqual(["@Grace me too", "Great"]);

      const kinds = async (who: string) => (await listNotifications(tx, who)).map((n) => n.kind).sort();
      // Ada: only Grace's comment on her post, not Alan's reply to Grace. Grace: Alan named her (a mention beats a reply). Alan: Ada replied to him.
      expect(await kinds(ada)).toEqual(["comment"]);
      expect(await kinds(grace)).toEqual(["mention"]);
      expect(await kinds(alan)).toEqual(["reply"]);
      expect(await countUnseenNotifications(tx, ada)).toBe(1);
      // Opening the pop-up clears the number but not the red dot, which reading does.
      const [told] = await listNotifications(tx, ada);
      await markNotificationsSeen(tx, ada, told!.id);
      expect((await listNotifications(tx, ada))[0]!.read).toBe(false);
      await markNotificationsRead(tx, grace, { id: told!.id });
      expect((await listNotifications(tx, ada))[0]!.read).toBe(false);
      await markNotificationsRead(tx, ada, { id: told!.id });
      expect((await listNotifications(tx, ada))[0]!.read).toBe(true);
      expect(await countUnseenNotifications(tx, ada)).toBe(0);
      expect(await addCommunityComment(tx, { postId, userId: ada, body: "x", parentId: crypto.randomUUID() })).toBeNull();
    });
  });

  test("mentions keep only current members named in the text; @everyone only when allowed", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      await tx`insert into public.tickets (profile_id, edition_id, status) select ${ada}, id, 'paid' from public.editions order by year desc limit 1`;
      const grace = await account(tx, "Grace");
      await tx`insert into public.tickets (profile_id, edition_id, status) select ${grace}, id, 'paid' from public.editions order by year desc limit 1`;
      const visitor = await account(tx, "Vic");

      expect(await resolveMentions(tx, "Hi @Grace and @Vic", [grace, visitor, "junk"], false)).toEqual([{ id: grace, name: "Grace" }]);
      expect(await resolveMentions(tx, "Hi all", [grace], false)).toEqual([]);
      expect(await resolveMentions(tx, "Hi @everyone", [], false)).toEqual([]);
      expect(await resolveMentions(tx, "Hi @everyone", [], true)).toEqual([{ id: "everyone", name: "everyone" }]);
      // A name no one else has, since suggestions stop at six and the local database may hold other Graces.
      const unique = `Gra${crypto.randomUUID().slice(0, 8)}`;
      await tx`update public.profiles set first_name = ${unique} where id = ${grace}`;
      expect((await findMentionable(tx, unique.toLowerCase())).map((p) => p.id)).toContain(grace);
      expect((await findMentionable(tx, "vic")).map((p) => p.id)).not.toContain(visitor);
    });
  });

  test("@everyone tells every current member once, and editing tells only the newly named", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ticket = (id: string) => tx`insert into public.tickets (profile_id, edition_id, status) select ${id}, id, 'paid' from public.editions order by year desc limit 1`;
      const admin = await account(tx, "Admin");
      const grace = await account(tx, "Grace");
      const alan = await account(tx, "Alan");
      await Promise.all([ticket(admin), ticket(grace), ticket(alan)]);

      const postId = await createCommunityPost(tx, {
        authorId: admin, body: "@everyone and @Grace: welcome", imageKey: null,
        mentions: [{ id: "everyone", name: "everyone" }, { id: grace, name: "Grace" }],
      });
      expect((await listNotifications(tx, grace)).filter((n) => n.postId === postId).map((n) => n.kind)).toEqual(["mention"]);
      expect((await listNotifications(tx, alan)).filter((n) => n.postId === postId).map((n) => n.kind)).toEqual(["everyone"]);
      expect((await listNotifications(tx, admin)).filter((n) => n.postId === postId)).toEqual([]);

      const plain = await createCommunityPost(tx, { authorId: grace, body: "Hello", imageKey: null });
      await editCommunityPost(tx, { postId: plain, userId: grace, body: "Hello @Alan", mentions: [{ id: alan, name: "Alan" }] });
      await editCommunityPost(tx, { postId: plain, userId: grace, body: "Hello @Alan!", mentions: [{ id: alan, name: "Alan" }] });
      expect((await listNotifications(tx, alan)).filter((n) => n.postId === plain).map((n) => n.kind)).toEqual(["mention"]);
    });
  });

  test("recent activity includes Community posts and comments", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const postId = await post(tx, ada, "Hello, everyone");
      await tx`update public.community_posts set created_at = now() - interval '1 hour' where id = ${postId}`;
      await addCommunityComment(tx, { postId, userId: ada, body: "And welcome" });
      expect(await listRecentActivity(tx, ada)).toMatchObject([
        { place: "community", kind: "comment", postId, postTitle: "Hello, everyone", excerpt: "And welcome" },
        { place: "community", kind: "post", postId, excerpt: null },
      ]);
    });
  });

  test("editing a comment keeps each earlier version with when it was written", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const postId = await post(tx, ada, "Hello");
      const commentId = (await addCommunityComment(tx, { postId, userId: grace, body: "First" }))!;
      await tx`update public.community_comments set created_at = now() - interval '2 hours' where id = ${commentId}`;

      expect(await editCommunityComment(tx, { commentId, userId: ada, body: "Not hers" })).toBe(false);
      expect(await editCommunityComment(tx, { commentId, userId: grace, body: "First" })).toBe(true);
      await editCommunityComment(tx, { commentId, userId: grace, body: "Second" });
      await tx`update public.community_comments set edited_at = now() - interval '1 hour' where id = ${commentId}`;
      await editCommunityComment(tx, { commentId, userId: grace, body: "Third" });

      const comment = (await listCommunityPosts(tx, ada, { postId }))[0]!.comments[0];
      expect(comment!.body).toBe("Third");
      expect(comment!.versions.map((v) => v.body)).toEqual(["Second", "First"]);
      const [created] = await tx<{ at: Date }[]>`select now() - interval '2 hours' as at`;
      expect(comment!.versions[1]!.writtenAt).toEqual(created!.at);
      expect(comment!.versions[0]!.writtenAt.getTime()).toBe(created!.at.getTime() + 60 * 60 * 1000);
    });
  });

  test("each member has one reaction to a post or comment, which they can change or take back", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const postId = await post(tx, ada, "Hello");
      const commentId = (await addCommunityComment(tx, { postId, userId: grace, body: "Hi" }))!;
      const react = (target: "post" | "comment", userId: string, reaction: string | null) =>
        setReaction(tx, { target, id: target === "post" ? postId : commentId, userId, reaction });

      await react("post", ada, "❤️");
      await react("post", grace, "👍");
      await react("post", grace, "❤️");
      await react("comment", ada, "🌱");
      const [seen] = await listCommunityPosts(tx, grace, { postId });
      expect(seen!.reactions).toEqual({ counts: [{ emoji: "❤️", count: 2 }], mine: "❤️" });
      expect(seen!.comments[0]!.reactions).toEqual({ counts: [{ emoji: "🌱", count: 1 }], mine: null });
      expect((await listReactors(tx, "post", postId)).map((r) => [r.name, r.emoji]).sort()).toEqual([["Ada", "❤️"], ["Grace", "❤️"]]);
      expect(await listReactors(tx, "comment", commentId)).toMatchObject([{ id: ada, name: "Ada", emoji: "🌱" }]);

      await react("post", grace, null);
      await react("comment", ada, null);
      const [after] = await listCommunityPosts(tx, grace, { postId });
      expect(after!.reactions).toEqual({ counts: [{ emoji: "❤️", count: 1 }], mine: null });
      expect(after!.comments[0]!.reactions).toEqual({ counts: [], mine: null });
      // A post or comment that's gone takes no reactions.
      await setReaction(tx, { target: "comment", id: postId, userId: ada, reaction: "👍" });
      expect(await listReactors(tx, "comment", postId)).toEqual([]);
    });
  });

  test("a comment can be a picture alone, and each earlier version keeps its picture", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const postId = await post(tx, ada, "Hello");
      const imageKey = `${crypto.randomUUID()}.gif`;
      const commentId = (await addCommunityComment(tx, { postId, userId: grace, body: "", imageKey }))!;
      const comment = async () => (await listCommunityPosts(tx, ada, { postId }))[0]!.comments[0]!;
      expect(await comment()).toMatchObject({ body: "", imageKey, versions: [] });
      expect((await listNotifications(tx, ada))[0]).toMatchObject({ kind: "comment", commentId, excerpt: "" });

      await editCommunityComment(tx, { commentId, userId: grace, body: "Words instead", imageKey: null });
      expect(await comment()).toMatchObject({ body: "Words instead", imageKey: null, versions: [{ body: "", imageKey }] });
      await editCommunityComment(tx, { commentId, userId: grace, body: "Words instead", imageKey });
      expect(await comment()).toMatchObject({ imageKey, versions: [{ body: "Words instead", imageKey: null }, { body: "", imageKey }] });
    });
  });

  test("photos come from posts, comments and replies, newest first, without GIFs", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await account(tx, "Ada");
      const grace = await account(tx, "Grace");
      const key = (ext: string) => `${crypto.randomUUID()}.${ext}`;
      const postPhoto = key("jpg");
      const postId = await createCommunityPost(tx, { authorId: ada, body: "Look", imageKey: postPhoto });
      await tx`update public.community_posts set created_at = now() + interval '1 day' where id = ${postId}`;
      const commentPhoto = key("png");
      const commentId = (await addCommunityComment(tx, { postId, userId: grace, body: "", imageKey: commentPhoto }))!;
      await tx`update public.community_comments set created_at = now() + interval '2 days' where id = ${commentId}`;
      await addCommunityComment(tx, { postId, userId: grace, body: "", imageKey: key("gif") });
      await post(tx, ada, "No picture");

      const photos = await listCommunityPhotos(tx);
      expect(photos).toEqual([
        { imageKey: commentPhoto, postId, commentId, authorName: "Grace", createdAt: expect.any(Date) },
        { imageKey: postPhoto, postId, commentId: null, authorName: "Ada", createdAt: expect.any(Date) },
      ]);
      expect((await listCommunityPhotos(tx, { before: photos[0]!.createdAt })).map((p) => p.imageKey)).toEqual([postPhoto]);
      await deleteCommunityPost(tx, { postId, userId: ada, moderator: false });
      expect(await listCommunityPhotos(tx)).toEqual([]);
    });
  });
});
