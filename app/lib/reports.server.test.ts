import { describe, expect, test } from "vitest";

import { checkAddressed } from "./community";
import {
  addCommunityComment,
  countUnseenNotifications,
  createCommunityPost,
  deleteCommunityPost,
  editCommunityComment,
  editCommunityPost,
  listCommunityPosts,
  listNotifications,
} from "./community.server";
import type { Db } from "./db.server";
import { addressReport, countOpenReports, listReports, sendReport } from "./reports.server";
import { connectTestDb, holdSnapshot } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, firstName: string, admin = false) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${firstName} where id = ${user!.id}`;
  if (admin) await tx`insert into public.admin_permissions (profile_id, permission) values (${user!.id}, 'full')`;
  return user!.id;
}

/** Ada's post with Grace's comment on it, which Alan reports; Lin and Mae are admins. */
async function scene(tx: Db) {
  const ada = await account(tx, "Ada");
  const grace = await account(tx, "Grace");
  const alan = await account(tx, "Alan");
  const lin = await account(tx, "Lin", true);
  const mae = await account(tx, "Mae", true);
  const postId = await createCommunityPost(tx, { authorId: ada, body: "Hello", imageKey: null });
  const commentId = (await addCommunityComment(tx, { postId, userId: grace, body: "Something unkind" }))!;
  return { ada, grace, alan, lin, mae, postId, commentId };
}

/** Reports about someone, as an admin with nothing to do with them sees the list. */
const NOBODY = "00000000-0000-4000-8000-000000000000";
const reportsOf = async (tx: Db, subjectId: string) => (await listReports(tx, NOBODY)).filter((r) => r.subjectId === subjectId);

describe("reports", () => {
  test("a report copies the comment and notifies active admins only, once per version", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ada, grace, alan, lin, mae, postId, commentId } = await scene(tx);
      await tx`update public.profiles set deactivated_at = now() where id = ${mae}`;

      expect(await sendReport(tx, { kind: "comment", id: commentId, reporterId: grace })).toBe("missing");
      expect(await sendReport(tx, { kind: "comment", id: crypto.randomUUID(), reporterId: alan })).toBe("missing");
      expect(await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan })).toBe("reported");
      expect(await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan })).toBe("already");

      const [report] = await reportsOf(tx, grace);
      expect(report).toMatchObject({ body: "Something unkind", subjectName: "Grace", reporterName: "Alan", addressedAt: null });

      expect(await listNotifications(tx, lin)).toMatchObject([
        { kind: "report", actorName: "Alan", excerpt: "Something unkind", report: { id: report!.id, subjectName: "Grace", addressedAt: null } },
      ]);
      expect(await countUnseenNotifications(tx, lin)).toBe(1);
      for (const other of [grace, alan, mae]) expect((await listNotifications(tx, other)).some((n) => n.kind === "report")).toBe(false);

      // Only the reporter sees that they reported it.
      const reported = async (who: string) => (await listCommunityPosts(tx, who, { postId }))[0]!.comments[0]!.reportedByViewer;
      expect(await reported(alan)).toBe(true);
      expect(await reported(ada)).toBe(false);
      expect(await reported(grace)).toBe(false);

      // An edited comment can be reported again, and the report keeps what it said before.
      await editCommunityComment(tx, { commentId, userId: grace, body: "Something nice" });
      await tx`update public.community_comments set edited_at = now() + interval '1 minute' where id = ${commentId}`;
      expect(await reported(alan)).toBe(false);
      expect(await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan })).toBe("reported");
      const edited = (await reportsOf(tx, grace)).find((r) => r.body === "Something nice");
      expect(edited!.earlierVersions.map((v) => v.body)).toEqual(["Something unkind"]);
    });
  });

  // The report goes straight into the table: sending one locks every admin, which a held snapshot
  // can't do once another run has deleted one of them.
  test("a report counts as open until an admin addresses it", async () => {
    await inRolledBackTransaction(async (tx) => {
      await holdSnapshot(tx);
      const mae = await account(tx, "Mae", true);
      const before = await countOpenReports(tx, mae);
      const [report] = await tx<{ id: string }[]>`
        insert into public.community_reports (kind, body, written_at, subject_name, reporter_name)
        values ('comment', 'Something unkind', now(), 'Grace', 'Alan') returning id
      `;
      expect(await countOpenReports(tx, mae)).toBe(before + 1);
      expect(await addressReport(tx, { reportId: report!.id, adminId: mae, how: "Spoke with Grace" })).toBe(true);
      expect(await countOpenReports(tx, mae)).toBe(before);
    });
  });

  test("an admin isn't told about a report of their own post, and can't address it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { alan, lin, mae } = await scene(tx);
      const postId = await createCommunityPost(tx, { authorId: lin, body: "Unkind", imageKey: null });
      const before = [await countOpenReports(tx, lin), await countOpenReports(tx, mae)] as const;
      expect(await sendReport(tx, { kind: "post", id: postId, reporterId: alan })).toBe("reported");
      const [report] = await reportsOf(tx, lin);

      const sees = async (who: string) => (await listReports(tx, who)).some((r) => r.id === report!.id);
      expect([await sees(lin), await sees(mae)]).toEqual([false, true]);
      const told = async (who: string) => (await listNotifications(tx, who)).filter((n) => n.kind === "report").length;
      expect([await told(lin), await told(mae)]).toEqual([0, 1]);
      expect([await countOpenReports(tx, lin), await countOpenReports(tx, mae)]).toEqual([before[0], before[1] + 1]);
      // One sent before admins were left out of their own doesn't show either.
      await tx`insert into public.notifications (recipient_id, actor_id, kind, report_id) values (${lin}, ${alan}, 'report', ${report!.id})`;
      expect([await told(lin), await countUnseenNotifications(tx, lin)]).toEqual([0, 0]);

      expect(await addressReport(tx, { reportId: report!.id, adminId: lin, how: "It was fine" })).toBe(false);
      expect((await reportsOf(tx, lin))[0]!.addressedAt).toBeNull();
      expect(await addressReport(tx, { reportId: report!.id, adminId: mae, how: "Spoke with Lin" })).toBe(true);
    });
  });

  test("the first admin to address a report is recorded, on its notification too", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { grace, alan, lin, mae, commentId } = await scene(tx);
      await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan });
      const [report] = await reportsOf(tx, grace);

      expect(await addressReport(tx, { reportId: report!.id, adminId: mae, how: "Spoke with Grace" })).toBe(true);
      expect(await addressReport(tx, { reportId: report!.id, adminId: lin, how: "Something else" })).toBe(false);

      const [addressed] = await reportsOf(tx, grace);
      expect(addressed).toMatchObject({ addressedByName: "Mae", howAddressed: "Spoke with Grace" });
      expect(addressed!.addressedAt).toBeInstanceOf(Date);
      const [told] = await listNotifications(tx, lin);
      expect(told!.report).toMatchObject({ addressedByName: "Mae" });
      expect(told!.report!.addressedAt).not.toBeNull();
      const [log] = await tx`select count(*)::int as count from public.change_log where row_id = ${report!.id}`;
      expect(log!.count).toBe(2);
    });
  });

  test("the record and its notification outlast the comment and the accounts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ada, grace, alan, lin, mae, postId, commentId } = await scene(tx);
      await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan });
      const id = (await reportsOf(tx, grace))[0]!.id;
      await addressReport(tx, { reportId: id, adminId: mae, how: "Removed it" });

      await deleteCommunityPost(tx, { postId, userId: ada, moderator: false });
      expect((await listNotifications(tx, lin)).map((n) => n.kind)).toEqual(["report"]);
      await tx`delete from auth.users where id in ${tx([grace, alan, mae])}`;

      expect((await listReports(tx, NOBODY)).find((r) => r.id === id)).toMatchObject({
        commentId: null,
        postId: null,
        subjectId: null,
        body: "Something unkind",
        subjectName: "Grace",
        reporterName: "Alan",
        addressedByName: "Mae",
        howAddressed: "Removed it",
      });
    });
  });

  test("a post is reported apart from its comments, with its photo and what it said before", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ada, grace, alan, lin, postId, commentId } = await scene(tx);
      const imageKey = `${crypto.randomUUID()}.png`;
      await tx`update public.community_posts set image_key = ${imageKey} where id = ${postId}`;
      await editCommunityPost(tx, { postId, userId: ada, body: "Hello, edited" });
      const reported = async (who: string) => {
        const [loaded] = await listCommunityPosts(tx, who, { postId });
        return [loaded!.reportedByViewer, loaded!.comments[0]!.reportedByViewer];
      };

      expect(await sendReport(tx, { kind: "post", id: postId, reporterId: ada })).toBe("missing");
      // A comment's id isn't a post's.
      expect(await sendReport(tx, { kind: "post", id: commentId, reporterId: alan })).toBe("missing");
      expect(await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan })).toBe("reported");
      expect(await reported(alan)).toEqual([false, true]);
      expect(await sendReport(tx, { kind: "post", id: postId, reporterId: alan })).toBe("reported");
      expect(await sendReport(tx, { kind: "post", id: postId, reporterId: alan })).toBe("already");
      expect(await sendReport(tx, { kind: "post", id: postId, reporterId: grace })).toBe("reported");
      expect(await reported(alan)).toEqual([true, true]);
      expect(await reported(lin)).toEqual([false, false]);

      const [report] = (await reportsOf(tx, ada)).filter((r) => r.reporterName === "Alan");
      expect(report).toMatchObject({ kind: "post", commentId: null, postId, body: "Hello, edited", imageKey, subjectName: "Ada" });
      expect(report!.earlierVersions.map((v) => v.body)).toEqual(["Hello"]);
      expect(Number.isNaN(Date.parse(report!.earlierVersions[0]!.writtenAt))).toBe(false);
      const told = (await listNotifications(tx, lin)).find((n) => n.report?.id === report!.id);
      expect(told).toMatchObject({ kind: "report", excerpt: "Hello, edited", report: { kind: "post", subjectName: "Ada" } });

      await deleteCommunityPost(tx, { postId, userId: ada, moderator: false });
      expect((await reportsOf(tx, ada)).map((r) => [r.kind, r.postId, r.body, r.imageKey])).toEqual([
        ["post", null, "Hello, edited", imageKey],
        ["post", null, "Hello, edited", imageKey],
      ]);
    });
  });

  test("someone who stops being an admin stops seeing reports", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { alan, lin, commentId } = await scene(tx);
      await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan });
      await tx`delete from public.admin_permissions where profile_id = ${lin}`;
      expect(await listNotifications(tx, lin)).toEqual([]);
      expect(await countUnseenNotifications(tx, lin)).toBe(0);
    });
  });

  test("addressing needs the box ticked and how", () => {
    const check = (fields: Record<string, string>) => checkAddressed(new Map(Object.entries(fields)));
    expect(check({ how: "Spoke with them" }).ok).toBe(false);
    expect(check({ addressed: "on", how: "  " }).ok).toBe(false);
    expect(check({ addressed: "on", how: "x".repeat(1001) }).ok).toBe(false);
    expect(check({ addressed: "on", how: " Spoke with them " })).toEqual({ ok: true, how: "Spoke with them" });
  });

  test("a comment's report keeps its picture, and the one it had before", async () => {
    await inRolledBackTransaction(async (tx) => {
      const { ada, grace, alan, postId } = await scene(tx);
      const [first, second] = [`${crypto.randomUUID()}.png`, `${crypto.randomUUID()}.gif`];
      const commentId = (await addCommunityComment(tx, { postId, userId: grace, body: "", imageKey: first }))!;
      await editCommunityComment(tx, { commentId, userId: grace, body: "", imageKey: second });
      expect(await sendReport(tx, { kind: "comment", id: commentId, reporterId: alan })).toBe("reported");
      await deleteCommunityPost(tx, { postId, userId: ada, moderator: false });
      const [report] = (await listReports(tx, NOBODY)).filter((r) => r.subjectId === grace);
      expect(report).toMatchObject({ kind: "comment", body: "", imageKey: second, earlierVersions: [{ body: "", imageKey: first }] });
    });
  });
});
