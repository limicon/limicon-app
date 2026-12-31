/** What telling people does when one of their accounts is deleted at the same moment, from another connection. */
import { expect, test } from "vitest";

import { queueAlert } from "./admin-alerts.server";
import { createCommunityPost, notify } from "./community.server";
import type { Db } from "./db.server";
import { queueUpdatePostEmails } from "./email-outbox.server";
import type { IncidentAnswers } from "./incidents";
import { submitIncident } from "./incidents.server";
import { EVERYONE } from "./mentions";
import { sendReport } from "./reports.server";
import { connectTestDb } from "./test-db";

const { sql, inRolledBackTransaction } = connectTestDb();
const { sql: elsewhere } = connectTestDb();

async function account(db: Db) {
  const [user] = await db<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`u-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

/** Makes them an admin who wants an email about every report and ticket sale. */
async function makeAdmin(tx: Db, id: string) {
  await tx`insert into public.admin_permissions (profile_id, permission) values (${id}, 'full')`;
  await tx`insert into public.admin_email_settings (profile_id, alerts, time_zone) values (${id}, '{report_new,incident_new,ticket_sold}', 'UTC')`;
}

const incident: IncidentAnswers = {
  contactBy: null, phone: null, occurredOn: null, occurredTime: null, occurredZone: "UTC",
  place: null, placeOther: null, placeDetails: null, types: [], typesOther: null,
  affected: null, affectedNames: null, affectedRoles: [], othersNames: null, othersRoles: [], witnesses: null,
  description: "What happened", leadUp: null, askedToStop: null, actionTaken: null, evidence: null,
  resolutionAttempted: null, resolved: null, preferences: [], comments: null,
  affectedMentions: [], othersMentions: [], witnessMentions: [], private: false, hiddenFrom: [],
};

test.each<[string, { notifies: boolean; prepare: (tx: Db, reporterId: string, tagged: string[]) => Promise<() => Promise<unknown>> }]>([
  ["a Community report", {
    notifies: true,
    prepare: async (tx, reporterId) => {
      const postId = await createCommunityPost(tx, { authorId: await account(tx), body: "Something unkind", imageKey: null });
      return () => sendReport(tx, { kind: "post", id: postId, reporterId });
    },
  }],
  ["an incident report", { notifies: true, prepare: async (tx, reporterId) => () => submitIncident(tx, reporterId, incident) }],
  // On its own, since a report's notifications have already waited for the deletion.
  ["an alert email", { notifies: false, prepare: async (tx, actor) => () => queueAlert(tx, "report_new", { event: crypto.randomUUID(), actor }) }],
  ["a mention", {
    notifies: true,
    prepare: async (tx, actorId, tagged) => {
      const postId = await createCommunityPost(tx, { authorId: actorId, body: "Hello", imageKey: null });
      return () => notify(tx, { actorId, postId, commentId: null, mentions: tagged.map((id) => ({ id, name: "Someone" })) });
    },
  }],
  ["@everyone", {
    notifies: true,
    prepare: async (tx, actorId) => {
      const postId = await createCommunityPost(tx, { authorId: actorId, body: "Hello", imageKey: null });
      return () => notify(tx, { actorId, postId, commentId: null, mentions: [{ id: EVERYONE, name: EVERYONE }] });
    },
  }],
  ["an Announcements post's email", {
    notifies: false,
    prepare: async (tx, authorId) => {
      const [post] = await tx<{ id: string }[]>`insert into public.update_posts (author_id, title, body) values (${authorId}, 'News', '[]') returning id`;
      return () => queueUpdatePostEmails(tx, { postId: post!.id, editionId: null, authorId, everyone: true });
    },
  }],
  ["a ticket sale", {
    notifies: false,
    prepare: async (tx, buyer) => () => tx`
      insert into public.tickets (profile_id, edition_id, status, amount_paid_cents)
      select ${buyer}, id, 'paid', 5000 from public.editions order by year desc limit 1
    `,
  }],
])("%s goes through while the account of someone it tells is being deleted, leaving them out", async (_, { notifies, prepare }) => {
  const leaving = await account(sql as unknown as Db);
  try {
    await inRolledBackTransaction(async (tx) => {
      const reporter = await account(tx);
      const staying = await account(tx);
      await makeAdmin(tx, staying);
      const send = await prepare(tx, reporter, [leaving, staying]);
      const [connection] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;

      let sent: Promise<unknown> | undefined;
      await elsewhere.begin(async (deleting) => {
        await deleting`delete from auth.users where id = ${leaving}`;
        // They're an admin only inside this test's transaction, so other test files never see one
        // come and go. Foreign keys are off for it, since checking them would wait for the deletion.
        await tx`set local session_replication_role = replica`;
        await makeAdmin(tx, leaving);
        await tx`set local session_replication_role = origin`;
        sent = send();
        sent.catch(() => {}); // Awaited below, once the deletion is committed.
        await expect.poll(async () => (await deleting`select pg_backend_pid() = any (pg_blocking_pids(${connection!.pid})) as waiting`)[0]!.waiting, { timeout: 10_000, interval: 10 }).toBe(true);
      });
      await sent;

      const both = tx([leaving, staying]);
      expect(await tx`select recipient_id as id from public.notifications where recipient_id in ${both}`).toEqual(notifies ? [{ id: staying }] : []);
      expect(await tx`select profile_id as id from public.email_outbox where profile_id in ${both}`).toEqual([{ id: staying }]);
    });
  } finally {
    await sql`delete from auth.users where id = ${leaving}`;
  }
});
