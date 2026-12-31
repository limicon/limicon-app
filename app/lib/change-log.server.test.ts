import { describe, expect, test } from "vitest";

import { listArchive, readArchiveFilters, restoreDeleted, restoreTemplateVersion } from "./change-log.server";
import { deleteCommunityComment, deleteCommunityPost, editCommunityComment, editCommunityPost, setReaction } from "./community.server";
import { asActor, type Db } from "./db.server";
import { getProfileForEdit, saveProfile } from "./profiles.server";
import { deleteSession } from "./sessions.server";
import { connectTestDb } from "./test-db";
import { plainToRichText } from "./rich-text";
import { createTemplate, deleteComment, deleteTemplate, editComment, updateTemplate } from "./updates.server";

// Runs against the local Supabase database from `npm run db:start`.
const { sql, inRolledBackTransaction } = connectTestDb();

/** An admin no incident report is hidden from. */
const VIEWER = crypto.randomUUID();

async function person(tx: Db, first: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role, raw_user_meta_data)
    values (gen_random_uuid(), ${`${first.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}@example.org`}, 'authenticated', 'authenticated',
            ${tx.json({ given_name: first })})
    returning id
  `;
  return user!.id;
}

describe("the archive", () => {
  test("logs who changed what, and puts a deleted session back with its hosts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2091) returning id`;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone) values (${edition!.id}, 'Soil and stories', 'America/Toronto') returning id
      `;
      await tx`insert into public.session_hosts (session_id, profile_id, role) values (${session!.id}, ${ada}, 'host')`;
      await tx`update public.sessions set title = 'Soil, seeds and stories' where id = ${session!.id}`;
      await tx`delete from public.sessions where id = ${session!.id}`;

      const { entries } = await listArchive(tx, readArchiveFilters(new URLSearchParams({ kind: "sessions", actor: ada })), VIEWER);
      const lines = entries.flatMap((e) => e.lines);
      expect(entries[0]!.actor).toBe("Ada");
      const deleted = lines.find((l) => l.action === "delete")!;
      expect(deleted).toMatchObject({ what: "Deleted session", label: "Soil, seeds and stories", alongWith: "1 session host", restorable: true });
      expect(lines.find((l) => l.action === "update")!.changes).toEqual([{ field: "title", from: "Soil and stories", to: "Soil, seeds and stories" }]);

      expect(await restoreDeleted(tx, deleted.id, ada)).toBe(2);
      expect(await tx`select title from public.sessions where id = ${session!.id}`).toEqual([{ title: "Soil, seeds and stories" }]);
      expect(await tx`select role from public.session_hosts where session_id = ${session!.id}`).toEqual([{ role: "host" }]);
      expect(await restoreDeleted(tx, deleted.id, ada)).toBe(0);
    });
  });

  test("keeps every field of deleted sessions and all that hangs off them, even several deleted together", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      const bo = await person(tx, "Bo");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2091) returning id`;
      const session = async (title: string) => {
        const [row] = await tx<{ id: string }[]>`
          insert into public.sessions (edition_id, title, time_zone, starts_at, ends_at)
          values (${edition!.id}, ${title}, 'America/Toronto', '2099-03-10T15:00:00Z', '2099-03-10T16:00:00Z') returning id
        `;
        await tx`insert into public.session_hosts (session_id, profile_id, role) values (${row!.id}, ${ada}, 'host')`;
        await tx`insert into public.host_feedback (session_id, profile_id, experience, had_tensions) values (${row!.id}, ${ada}, '{energizing}', false)`;
        await tx`insert into public.session_harvests (session_id, profile_id, one_word) values (${row!.id}, ${bo}, 'Alive')`;
        return row!.id;
      };
      const first = await session("Soil");
      const second = await session("Seeds");
      await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${second}, ${bo}, 'registered')`;

      const tables = ["session_hosts", "session_rsvps", "host_feedback", "session_harvests"];
      const everything = async () => {
        const found: unknown[] = [await tx`select to_jsonb(s) as row from public.sessions s where id in (${first}, ${second}) order by id`];
        for (const table of tables) {
          found.push(await tx`select to_jsonb(t) as row from ${tx(`public.${table}`)} t where session_id in (${first}, ${second}) order by session_id, profile_id`);
        }
        return JSON.parse(JSON.stringify(found)) as unknown[][];
      };
      const before = await everything();
      expect(before.map((rows) => rows.length)).toEqual([2, 2, 1, 2, 2]);

      // The app's own delete, then one straight from the database that takes an RSVP with it.
      await deleteSession(tx, first);
      await tx`delete from public.sessions where id = ${second}`;
      expect((await everything()).flat()).toEqual([]);

      const { entries } = await listArchive(tx, readArchiveFilters(new URLSearchParams({ show: "deleted", kind: "sessions", actor: ada })), VIEWER);
      const deleted = entries.flatMap((e) => e.lines).find((l) => l.action === "delete")!;
      expect(deleted).toMatchObject({ what: "Deleted 2 sessions", label: "Soil, Seeds", restorable: true });

      expect(await restoreDeleted(tx, deleted.id, ada)).toBe(9);
      expect(await everything()).toEqual(before);
    });
  });
});

describe("Announcements templates", () => {
  test("every version stays in the archive, and any of them can be brought back", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const name = `Weekly ${crypto.randomUUID()}`;
      const id = (await createTemplate(tx, { userId: ada, name, title: "One", body: plainToRichText("First") }))!;
      await updateTemplate(tx, id, { userId: ada, isAdmin: false, title: "Two", body: plainToRichText("Second") });
      await updateTemplate(tx, id, { userId: ada, isAdmin: false, title: "Three", body: plainToRichText("Third") });
      const now = async () => (await tx`select name, title, body from public.update_templates where id = ${id}`)[0];
      // The archive groups rows by transaction, and this test is one, so each change is read alone.
      const updates = () => tx<{ id: number; title: string }[]>`
        select id::int as id, old_row ->> 'title' as title from public.change_log
        where table_name = 'update_templates' and row_id = ${id} and action = 'update' order by change_log.id
      `;

      const [first] = await updates();
      expect((await updates()).map((u) => u.title)).toEqual(["One", "Two"]);
      expect(await restoreTemplateVersion(tx, first!.id)).toBe(1);
      expect(await now()).toEqual({ name, title: "One", body: plainToRichText("First") });
      // What it replaced is kept too.
      const last = (await updates()).at(-1)!;
      expect(last.title).toBe("Three");
      expect(await restoreTemplateVersion(tx, last.id)).toBe(1);
      expect(await now()).toEqual({ name, title: "Three", body: plainToRichText("Third") });

      // A deleted template has no version to bring back until it's restored.
      expect(await deleteTemplate(tx, id)).toBe(true);
      expect(await restoreTemplateVersion(tx, first!.id)).toBe(0);
      const [gone] = await tx<{ id: number }[]>`
        select id::int as id from public.change_log where table_name = 'update_templates' and row_id = ${id} and action = 'delete'
      `;
      expect(await restoreTemplateVersion(tx, gone!.id)).toBe(0);
      // While another template has its name it can't come back, but it still can once that one is gone.
      const other = (await createTemplate(tx, { userId: ada, name: name.toUpperCase(), title: "", body: plainToRichText("Other") }))!;
      expect(await restoreDeleted(tx, gone!.id, ada)).toBe(0);
      await deleteTemplate(tx, other);
      // This test is one transaction, so both deletes are restored together, and only the first has room.
      expect(await restoreDeleted(tx, gone!.id, ada)).toBe(1);
      expect(await now()).toMatchObject({ title: "Three" });
    });
  });

  test("the archive shows the version an update replaced", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const name = `Weekly ${crypto.randomUUID()}`;
      const id = (await createTemplate(tx, { userId: ada, name, title: "One", body: plainToRichText("First") }))!;
      await updateTemplate(tx, id, { userId: ada, isAdmin: false, title: "Two", body: plainToRichText("Second") });
      const { entries } = await listArchive(tx, readArchiveFilters(new URLSearchParams({ kind: "update_templates", actor: ada })), VIEWER);
      const lines = entries.flatMap((e) => e.lines);
      // Everything in this test is one transaction, so its new account is in the same entry.
      const line = (what: string) => lines.find((l) => l.what === what);
      expect(line("Added Announcements template")).toMatchObject({ label: name, earlierVersion: null });
      expect(line("Updated Announcements template")).toMatchObject({
        label: name, earlierVersion: { title: "One", body: plainToRichText("First") },
      });
    });
  });
});

describe("what members write", () => {
  const archive = async (tx: Db, query: Record<string, string>) =>
    (await listArchive(tx, readArchiveFilters(new URLSearchParams(query)), VIEWER)).entries.flatMap((e) => e.lines);

  test("a deleted Community post keeps its words, its edits, and everyone's comments on it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      const bo = await person(tx, "Bo");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [post] = await tx<{ id: string }[]>`insert into public.community_posts (author_id, body) values (${ada}, 'First words') returning id`;
      await editCommunityPost(tx, { postId: post!.id, userId: ada, body: "Second words" });
      const long = `A long comment. ${"word ".repeat(60)}end.`;
      const [comment] = await tx<{ id: string }[]>`
        insert into public.community_comments (post_id, author_id, body) values (${post!.id}, ${bo}, 'Before the edit') returning id
      `;
      await editCommunityComment(tx, { commentId: comment!.id, userId: bo, body: long });
      await setReaction(tx, { target: "post", id: post!.id, userId: bo, reaction: "👍" });
      await setReaction(tx, { target: "comment", id: comment!.id, userId: ada, reaction: "🌱" });

      expect(await deleteCommunityPost(tx, { postId: post!.id, userId: ada, moderator: false })).toBe(true);

      const lines = await archive(tx, { show: "deleted", actor: ada });
      const gone = lines.find((l) => l.what === "Deleted Community post")!;
      expect(gone).toMatchObject({ alongWith: "1 Community post reaction, 1 Community comment reaction", restorable: false });
      expect(gone.records[0]).toMatchObject({ by: "Ada", text: "Second words", earlier: [{ text: "First words" }] });
      const comments = lines.find((l) => l.what === "Deleted Community comment")!;
      expect(comments.records[0]).toMatchObject({ by: "Bo", on: "Second words", text: long, earlier: [{ text: "Before the edit" }] });
      const edit = lines.find((l) => l.what === "Updated Community comment")!;
      expect(edit.changes).toEqual([{ field: "body", from: "Before the edit", to: long }]);

      // A record to read: nobody can put a member's deleted words back.
      expect(await restoreDeleted(tx, gone.id, ada)).toBe(0);
      expect(await tx`select 1 from public.community_posts where id = ${post!.id}`).toHaveLength(0);
    });
  });

  test("a comment an admin deletes shows who wrote it and its replies, even after their accounts go", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      const bo = await person(tx, "Bo");
      const cy = await person(tx, "Cy");
      const [post] = await tx<{ id: string }[]>`insert into public.community_posts (author_id, body) values (${ada}, 'Hello') returning id`;
      const [comment] = await tx<{ id: string }[]>`
        insert into public.community_comments (post_id, author_id, body) values (${post!.id}, ${bo}, 'Harsh words') returning id
      `;
      await tx`insert into public.community_comments (post_id, parent_id, author_id, body) values (${post!.id}, ${comment!.id}, ${cy}, 'A reply')`;
      await tx`select set_config('app.actor', ${ada}, true)`;
      expect(await deleteCommunityComment(tx, { commentId: comment!.id, userId: ada, moderator: true })).toBe(true);
      await tx`delete from auth.users where id = ${bo}`;

      const [line] = (await archive(tx, { kind: "community_comments", actor: ada })).filter((l) => l.what.includes("Community comments"));
      expect(line!.records.map((r) => [r.by, r.on, r.text])).toEqual([
        ["Bo", "Hello", "Harsh words"],
        ["Cy", "Hello", "A reply"],
      ]);
    });
  });

  test("restoring an Announcements post brings back its reactions, pictures and likes logged before likes had an emoji", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      const bo = await person(tx, "Bo");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [post] = await tx<{ id: string }[]>`
        insert into public.update_posts (author_id, title, body) values (${ada}, 'News', ${tx.json({ type: "doc" })}) returning id
      `;
      const imageKey = `${crypto.randomUUID()}.gif`;
      const [comment] = await tx<{ id: string }[]>`
        insert into public.update_comments (post_id, author_id, body, image_key) values (${post!.id}, ${bo}, '', ${imageKey}) returning id
      `;
      await setReaction(tx, { target: "update-post", id: post!.id, userId: ada, reaction: "🎉" });
      await setReaction(tx, { target: "update-post", id: post!.id, userId: bo, reaction: "🌱" });
      await setReaction(tx, { target: "update-comment", id: comment!.id, userId: ada, reaction: "❤️" });
      await tx`delete from public.update_posts where id = ${post!.id}`;
      await tx`
        update public.change_log set old_row = old_row - 'reaction'
        where table_name = 'update_post_likes' and old_row ->> 'post_id' = ${post!.id} and old_row ->> 'profile_id' = ${bo}
      `;

      const deleted = (await archive(tx, { show: "deleted", actor: ada })).find((l) => l.what === "Deleted Announcements post")!;
      expect(deleted.alongWith).toBe("2 Announcements post reactions, 1 Announcements comment reaction");
      expect(await restoreDeleted(tx, deleted.id, ada)).toBe(5);
      expect(await tx`select reaction from public.update_post_likes where post_id = ${post!.id} and profile_id = ${ada}`).toEqual([{ reaction: "🎉" }]);
      expect(await tx`select reaction from public.update_post_likes where post_id = ${post!.id} and profile_id = ${bo}`).toEqual([{ reaction: "👍" }]);
      expect(await tx`select reaction from public.update_comment_likes where comment_id = ${comment!.id}`).toEqual([{ reaction: "❤️" }]);
      expect(await tx`select image_key from public.update_comments where id = ${comment!.id}`).toEqual([{ image_key: imageKey }]);
    });
  });

  test("a member deleting only their Announcements comment is on the page, with its earlier text", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [post] = await tx<{ id: string }[]>`
        insert into public.update_posts (author_id, title, body) values (${ada}, 'News', ${tx.json({ type: "doc" })}) returning id
      `;
      const [comment] = await tx<{ id: string }[]>`
        insert into public.update_comments (post_id, author_id, body) values (${post!.id}, ${ada}, 'Draft thought') returning id
      `;
      expect(await editComment(tx, { commentId: comment!.id, userId: ada, body: "Final thought" })).toBe("saved");
      expect(await deleteComment(tx, { commentId: comment!.id, userId: ada, moderator: false })).toBe(true);

      const line = (await archive(tx, { show: "deleted", actor: ada })).find((l) => l.what === "Deleted Announcements comment")!;
      expect(line).toMatchObject({ restorable: false, records: [{ by: "Ada", on: "News", text: "Final thought", earlier: [{ text: "Draft thought" }] }] });
    });
  });

  test("changed feedback about tensions, harvests and answers keep what they said", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2091) returning id`;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone) values (${edition!.id}, 'Soil', 'America/Toronto') returning id
      `;
      const keys = { session_id: session!.id, profile_id: ada };
      const tense = { had_tensions: true, tensions_other: "Raised voices", tensions_description: "Two people argued", wants_support: true };
      await tx`insert into public.host_feedback ${tx({ ...keys, experience: ["energizing"], ...tense })}`;
      await tx`
        update public.host_feedback set had_tensions = false, tensions_other = null, tensions_description = null, wants_support = null
        where session_id = ${session!.id}
      `;
      await tx`insert into public.session_harvests ${tx({ ...keys, one_word: "Uneasy" })}`;
      await tx`update public.session_harvests set one_word = 'Fine' where session_id = ${session!.id}`;
      for (const question of ["address", "topic"]) {
        await tx`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${ada}, ${edition!.id}, ${question}, 'Old')`;
      }
      await tx`update public.registration_answers set answer = 'New' where profile_id = ${ada}`;
      await tx`delete from public.registration_answers where profile_id = ${ada} and question = 'topic'`;

      const lines = await archive(tx, { actor: ada });
      const feedback = lines.find((l) => l.what === "Updated host feedback form")!;
      expect(feedback).toMatchObject({ label: "Ada", on: "Soil" });
      expect(feedback.changes).toContainEqual({ field: "tensions description", from: "Two people argued", to: "(empty)" });
      expect(feedback.changes).toContainEqual({ field: "had tensions", from: "yes", to: "no" });
      expect(lines.find((l) => l.what === "Updated session participant feedback")!.changes).toEqual([{ field: "one word", from: "Uneasy", to: "Fine" }]);
      expect(lines.filter((l) => l.what === "Updated registration answer").map((l) => l.label).sort()).toEqual(["Ada, address", "Ada, topic"]);
      expect(lines.find((l) => l.what === "Deleted registration answer")!.records[0]!.text).toContain("answer: New");
    });
  });

  test("a changed session content form doesn't show its recordings, which may be for participants only", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2091) returning id`;
      const [session] = await tx<{ id: string }[]>`
        insert into public.sessions (edition_id, title, time_zone, privacy) values (${edition!.id}, 'Soil', 'America/Toronto', 'participants') returning id
      `;
      await tx`insert into public.session_content (session_id, profile_id, recording_link) values (${session!.id}, ${ada}, 'https://zoom.us/rec/old')`;
      await tx`update public.session_content set recording_link = 'https://zoom.us/rec/new' where session_id = ${session!.id}`;
      const line = (await archive(tx, { actor: ada, kind: "session_content" })).find((l) => l.action === "update")!;
      expect(line.changes).toContainEqual({ field: "recording link", from: "(not shown)", to: "(not shown)" });
      expect(JSON.stringify(line)).not.toContain("zoom.us");
    });
  });

  test("changed and removed reactions and canceled RSVPs show when chosen, and not otherwise", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      const [post] = await tx<{ id: string }[]>`insert into public.community_posts (author_id, body) values (${ada}, 'Hello') returning id`;
      await setReaction(tx, { target: "post", id: post!.id, userId: ada, reaction: "👍" });
      await setReaction(tx, { target: "post", id: post!.id, userId: ada, reaction: "🎉" });
      await setReaction(tx, { target: "post", id: post!.id, userId: ada, reaction: null });
      expect((await archive(tx, { actor: ada })).filter((l) => l.what.includes("reaction"))).toEqual([]);
      const lines = await archive(tx, { actor: ada, kind: "community_post_likes" });
      expect(lines.find((l) => l.action === "update")!.changes).toEqual([{ field: "reaction", from: "👍", to: "🎉" }]);
      expect(lines).toContainEqual(
        expect.objectContaining({ what: "Deleted Community post reaction", label: "🎉, Ada", on: "Hello", restorable: false }),
      );
    });
  });

  test("a profile save logs only the lists it changed, before and after", async () => {
    await inRolledBackTransaction(async (tx) => {
      const ada = await person(tx, "Ada");
      await tx`select set_config('app.actor', ${ada}, true)`;
      await tx`insert into public.profile_links ${tx({ profile_id: ada, platform: "website", value: "example.org", position: 0 })}`;
      await tx`insert into public.profile_keywords ${tx({ profile_id: ada, kind: "skill", keyword: "Maths", key: "maths", position: 0 })}`;
      const logged = async () => Number((await tx`select coalesce(max(id), 0) as id from public.change_log`)[0]!.id);
      // Only this transaction's changes: others using the database can commit theirs meanwhile.
      const since = async (id: number) =>
        (await tx`select table_name, action from public.change_log where id > ${id} and txid = txid_current() order by id`).map((r) => `${r.table_name} ${r.action}`);
      const profile = (await getProfileForEdit(tx, ada))!;

      let mark = await logged();
      await saveProfile(tx, ada, profile);
      expect(await since(mark)).toEqual([]);

      mark = await logged();
      await saveProfile(tx, ada, { ...profile, links: [] });
      expect(await since(mark)).toEqual(["profile_links delete"]);
      expect((await getProfileForEdit(tx, ada))!.skills).toEqual(["Maths"]);

      const line = (await archive(tx, { actor: ada, kind: "profile_links" })).find((l) => l.what.endsWith("profile links"))!;
      expect(line).toMatchObject({ label: "Ada", restorable: false });
      expect(line.changes[0]!.from).toBe("website, example.org");
    });
  });
});

describe("asActor", () => {
  test("tags a form post's changes with who sent it, and rolls back on a server error", async () => {
    let seen: unknown;
    let actor: unknown;
    const someone = { id: crypto.randomUUID() };
    const response = await asActor(sql as unknown as Db, someone.id, async (tx) => {
      [actor] = await tx`select current_setting('app.actor') as id`;
      // The sender's account, made inside the post so the rollback removes it too.
      await tx`insert into auth.users (id, email, aud, role) values (${someone.id}, ${`actor-${someone.id}@example.org`}, 'authenticated', 'authenticated')`;
      // Code that opens its own transaction gets a savepoint inside the form post's.
      await tx.begin(async (inner) => {
        await inner`insert into public.faq_entries (question, answer) values ('Rolled back?', 'Yes')`;
      });
      [seen] = await tx`select actor_id from public.change_log where table_name = 'faq_entries' order by id desc limit 1`;
      return new Response("Something broke", { status: 500 });
    });
    expect(response.status).toBe(500);
    expect(actor).toEqual({ id: someone.id });
    expect(seen).toEqual({ actor_id: someone.id });
    expect(await sql`select 1 from public.faq_entries where question = 'Rolled back?'`).toHaveLength(0);
    expect(await sql`select 1 from auth.users where id = ${someone.id}`).toHaveLength(0);
  });
});
