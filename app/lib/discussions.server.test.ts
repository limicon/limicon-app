import { afterEach, expect, test, vi } from "vitest";

import type { AlertKey } from "./admin-alerts";
import { saveAlertSettings } from "./admin-alerts.server";
import { setUserRoles } from "./admin-roles.server";
import { setReaction } from "./community.server";
import type { Db } from "./db.server";
import {
  addDiscussionComment, countNewDiscussions, createDiscussion, deleteDiscussion, discussionMentions, discussionsVersion, editDiscussion,
  getTaskDiscussion, listDiscussionPeople, listDiscussions, makeDiscussionTask, markAllSeen, markSeen, setIgnored,
} from "./discussions.server";
import { sendDueEmails } from "./email-outbox.server";
import { getTask } from "./tasks.server";
import { clearTable, connectTestDb, takeOutbox } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();
vi.setConfig({ testTimeout: 30_000 });
afterEach(() => vi.unstubAllGlobals());

/** Someone on the Organizing Team since yesterday, an admin who isn't (`team` null), or someone with another role. */
async function person(tx: Db, first: string, role = "full", team: string | null = "organizing") {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${`${first.toLowerCase()}-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated') returning id`;
  await tx`update public.profiles set first_name = ${first}, last_name = 'Zq' where id = ${user!.id}`;
  await setUserRoles(tx, user!.id, [role], user!.id);
  await tx`update public.admin_permissions set granted_at = now() - interval '1 day', teams = ${role === "full" && team ? [team] : []}::text[] where profile_id = ${user!.id}`;
  return user!.id;
}
const say = (body: string, mentions: { id: string; name: string }[] = []) => ({ body, doc: null, imageKey: null, mentions });

test("posts, comments and replies are new to others until seen, and an ignored post only when it tags them", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "discussion_posts");
    const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
    const hall = await createDiscussion(tx, ada, say("Which hall?"));
    const food = await createDiscussion(tx, bo, say("Food"));
    expect([await countNewDiscussions(tx, ada), await countNewDiscussions(tx, bo), await countNewDiscussions(tx, cy)]).toEqual([1, 1, 2]);

    const first = (await addDiscussionComment(tx, bo, { ...say("The big one"), postId: hall, parentId: null }))!;
    const reply = (await addDiscussionComment(tx, ada, { ...say("Agreed"), postId: hall, parentId: first }))!;
    // A reply to a reply joins the same thread.
    await addDiscussionComment(tx, cy, { ...say("Me too"), postId: hall, parentId: reply });
    const [top, other] = await listDiscussions(tx, ada);
    expect([top!.id, other!.id]).toEqual([hall, food]);
    expect(top!.threads.map((t) => [t.body, t.replies.map((r) => r.body)])).toEqual([["The big one", ["Agreed", "Me too"]]]);
    expect(top).toMatchObject({ commentCount: 3, fresh: 2, authorName: "Ada Zq" });

    // Seeing it up to a moment leaves what came after; it never goes back.
    await markSeen(tx, ada, [hall], new Date(new Date(top!.threads[0]!.createdAt).getTime() + 1));
    const left = await countNewDiscussions(tx, ada);
    expect(left).toBe(2);
    await markAllSeen(tx, ada);
    await markSeen(tx, ada, [hall], new Date(0));
    expect(await countNewDiscussions(tx, ada)).toBe(0);

    await setIgnored(tx, ada, food, true);
    await addDiscussionComment(tx, cy, { ...say("Pizza"), postId: food, parentId: null });
    expect(await countNewDiscussions(tx, ada)).toBe(0);
    expect(await countNewDiscussions(tx, bo)).toBeGreaterThan(0);
    await addDiscussionComment(tx, cy, { ...say("@Ada Zq you choose", [{ id: ada, name: "Ada Zq" }]), postId: food, parentId: null });
    expect(await countNewDiscussions(tx, ada)).toBe(1);
    // Stopping doesn't bring back what she skipped.
    await setIgnored(tx, ada, food, false);
    expect(await countNewDiscussions(tx, ada)).toBe(0);

    // Someone made an admin today isn't handed everything from before.
    const dee = await person(tx, "Dee");
    await tx`update public.admin_permissions set granted_at = clock_timestamp() where profile_id = ${dee}`;
    expect(await countNewDiscussions(tx, dee)).toBe(0);
  });
});

test("people change and delete only their own, react, search, and tag only the Organizing Team", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "discussion_posts");
    await tx`insert into public.admin_roles (key, name, privileges) values ('mail_test', 'Mail test', '{inbox}')`;
    const [ada, bo, eve] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Eve", "mail_test")];
    const tess = await person(tx, "Tess", "full", "tech");
    const post = await createDiscussion(tx, ada, say("Budget 100%"));
    const version = await discussionsVersion(tx);
    const comment = (await addDiscussionComment(tx, bo, { ...say("Fine"), postId: post, parentId: null }))!;
    expect(await discussionsVersion(tx)).not.toBe(version);

    expect(await editDiscussion(tx, bo, "post", post, say("Mine now"))).toBe(false);
    expect(await deleteDiscussion(tx, ada, "comment", comment)).toBe(false);
    expect(await editDiscussion(tx, bo, "comment", comment, say("Good"))).toBe(true);
    await setReaction(tx, { target: "discussion-comment", id: comment, userId: ada, reaction: "❤️" });
    const [shown] = await listDiscussions(tx, ada, { query: "goo" });
    expect(shown!.threads[0]).toMatchObject({ body: "Good", editedAt: expect.any(Date), reactions: { counts: [{ emoji: "❤️", count: 1 }], mine: "❤️" } });
    expect(await listDiscussions(tx, ada, { query: "100%" })).toHaveLength(1);
    expect(await listDiscussions(tx, ada, { query: "%zz%" })).toEqual([]);

    const ids = (await listDiscussionPeople(tx)).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([ada, bo]));
    expect(ids).not.toContain(eve);
    expect(ids).not.toContain(tess);
    expect(await discussionMentions(tx, "@Tess Zq", [tess])).toEqual([]);
    expect(await discussionMentions(tx, "@Bo Zq and @Eve Zq", [bo, eve])).toEqual([{ id: bo, name: "Bo Zq" }]);
    expect(await discussionMentions(tx, "@everyone look", [])).toEqual([{ id: "everyone", name: "everyone" }]);

    expect(await deleteDiscussion(tx, ada, "post", post)).toBe(true);
    expect(await addDiscussionComment(tx, bo, { ...say("Late"), postId: post, parentId: null })).toBeNull();
  });
});

test("each admin gets one email for the closest reason they chose, unless they've read it or ignore it", async () => {
  await inRolledBackTransaction(async (tx) => {
    await takeOutbox(tx);
    await clearTable(tx, "discussion_posts");
    await clearTable(tx, "admin_email_settings");
    const [ada, bo, cy] = [await person(tx, "Ada"), await person(tx, "Bo"), await person(tx, "Cy")];
    const tess = await person(tx, "Tess", "full", "tech");
    const wants = (id: string, ...alerts: AlertKey[]) => saveAlertSettings(tx, id, { scheduled: false, alerts, times: [] }, "UTC");
    await wants(ada, "discussion_tagged", "discussion_reply", "discussion_any");
    await wants(bo, "discussion_tagged");
    await wants(cy, "discussion_any");
    // An admin off the Organizing Team hears nothing, whatever she chose while on it.
    await wants(tess, "discussion_tagged", "discussion_any");

    const deliver = async () => {
      const sent: string[] = [];
      vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
        const email = JSON.parse(init.body) as { To: string; Subject: string };
        sent.push(`${email.To.split("-")[0]}: ${email.Subject}`);
        return new Response(JSON.stringify({ MessageID: crypto.randomUUID() }));
      }));
      await tx`update public.email_outbox set send_after = now() - interval '1 second' where done_at is null`;
      await sendDueEmails(tx, { token: "t", origin: "https://limicon.test" });
      return sent.sort();
    };

    const post = await createDiscussion(tx, ada, say("Hall?"));
    const [waiting] = await tx<{ later: boolean }[]>`select send_after > now() + interval '4 minutes' as later from public.email_outbox where done_at is null`;
    expect(waiting!.later).toBe(true);
    expect(await deliver()).toEqual(["cy: Ada Zq posted in Discussions"]);

    await addDiscussionComment(tx, cy, { ...say("@Bo Zq?", [{ id: bo, name: "Bo Zq" }]), postId: post, parentId: null });
    expect(await deliver()).toEqual(["ada: Cy Zq answered you in Discussions", "bo: Cy Zq tagged you in Discussions"]);

    await addDiscussionComment(tx, bo, { ...say("Yes"), postId: post, parentId: null });
    await markAllSeen(tx, ada);
    await setIgnored(tx, cy, post, true);
    expect(await deliver()).toEqual([]);
    await addDiscussionComment(tx, bo, { ...say("@everyone done", [{ id: "everyone", name: "everyone" }]), postId: post, parentId: null });
    // @everyone doesn't break through for someone ignoring it; their name would.
    expect(await deliver()).toEqual(["ada: Bo Zq tagged you in Discussions"]);
  });
});

test("a post or comment becomes a task, which shows under it and outlives it", async () => {
  await inRolledBackTransaction(async (tx) => {
    await clearTable(tx, "discussion_posts");
    const [ada, bo] = [await person(tx, "Ada"), await person(tx, "Bo")];
    const post = await createDiscussion(tx, ada, say("Hall"));
    const comment = (await addDiscussionComment(tx, bo, { ...say("Book the big one"), postId: post, parentId: null }))!;
    const version = await discussionsVersion(tx);
    const id = (await makeDiscussionTask(tx, ada, "comment", comment, { title: "Book the big hall", people: [bo], dueOn: "2027-01-05" }))!;
    expect(await discussionsVersion(tx)).not.toBe(version);
    const [shown] = await listDiscussions(tx, ada);
    expect(shown!.tasks).toEqual([]);
    expect(shown!.threads[0]!.tasks).toEqual([{ id, title: "Book the big hall", done: false }]);
    expect(await getTaskDiscussion(tx, id)).toBe(post);
    expect(await makeDiscussionTask(tx, ada, "post", comment, { title: "Nothing", people: [ada], dueOn: null })).toBeNull();

    await deleteDiscussion(tx, ada, "post", post);
    expect(await getTaskDiscussion(tx, id)).toBeNull();
    expect(await getTask(tx, id, { id: bo, isAdmin: false, canInbox: false })).toMatchObject({ title: "Book the big hall", dueOn: "2027-01-05", people: [{ id: bo }] });
  });
});
