/** What telling the admins does when one of their accounts is deleted at the same moment, from another connection. */
import { expect, test } from "vitest";

import { queueAlert } from "./admin-alerts.server";
import { addCommunityComment, createCommunityPost } from "./community.server";
import type { Db } from "./db.server";
import type { IncidentAnswers } from "./incidents";
import { submitIncident } from "./incidents.server";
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

/** Makes them an admin who wants an email about every report. */
async function makeAdmin(tx: Db, id: string) {
  await tx`insert into public.admin_permissions (profile_id, permission) values (${id}, 'full')`;
  await tx`insert into public.admin_email_settings (profile_id, alerts, time_zone) values (${id}, '{report_new,incident_new}', 'UTC')`;
}

const incident: IncidentAnswers = {
  contactBy: null, phone: null, occurredOn: null, occurredTime: null, occurredZone: "UTC",
  place: null, placeOther: null, placeDetails: null, types: [], typesOther: null,
  affected: null, affectedNames: null, affectedRoles: [], othersNames: null, othersRoles: [], witnesses: null,
  description: "What happened", leadUp: null, askedToStop: null, actionTaken: null, evidence: null,
  resolutionAttempted: null, resolved: null, preferences: [], comments: null,
  affectedMentions: [], othersMentions: [], witnessMentions: [], private: false, hiddenFrom: [],
};

test.each<[string, { notifies: boolean; prepare: (tx: Db, reporterId: string) => Promise<() => Promise<unknown>> }]>([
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
])("%s goes through while an admin's account is being deleted, leaving them out", async (_, { notifies, prepare }) => {
  const leaving = await account(sql as unknown as Db);
  try {
    await inRolledBackTransaction(async (tx) => {
      const reporter = await account(tx);
      const staying = await account(tx);
      await makeAdmin(tx, staying);
      const send = await prepare(tx, reporter);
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
        await expect.poll(async () => (await deleting`select cardinality(pg_blocking_pids(${connection!.pid})) as blockers`)[0]!.blockers, { timeout: 10_000, interval: 10 }).toBe(1);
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
