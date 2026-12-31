import { describe, expect, test } from "vitest";

import { listArchive, readArchiveFilters } from "./change-log.server";
import { countUnseenNotifications, listNotifications } from "./community.server";
import type { Db } from "./db.server";
import { isTaggedIn, withTags, type IncidentAnswers } from "./incidents";
import { addressIncident, countOpenIncidents, listIncidents, readIncidentTags, submitIncident } from "./incidents.server";
import { connectTestDb, holdSnapshot } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, firstName: string, admin = false) {
  const email = `u-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${firstName} where id = ${user!.id}`;
  if (admin) await tx`insert into public.admin_permissions (profile_id, permission) values (${user!.id}, 'full')`;
  return { id: user!.id, email };
}

const answers: IncidentAnswers = {
  contactBy: "phone",
  phone: "555 0100",
  occurredOn: "2027-03-20",
  occurredTime: "15:30",
  occurredZone: "America/Toronto",
  place: "other",
  placeOther: "On Miro",
  placeDetails: "The shared board",
  types: ["intimidation", "did_not_stop"],
  typesOther: "Spam",
  affected: "me_and_others",
  affectedNames: "Ada",
  affectedRoles: ["participant", "host"],
  othersNames: "Someone, with a comma",
  othersRoles: ["unsure"],
  witnesses: null,
  description: "First line\nSecond line",
  leadUp: "Earlier messages",
  askedToStop: "continued",
  actionTaken: null,
  evidence: "The chat log",
  resolutionAttempted: "yes",
  resolved: "no",
  preferences: ["talk_first", "unnamed"],
  comments: null,
  affectedMentions: [],
  othersMentions: [],
  witnessMentions: [],
  private: false,
  hiddenFrom: [],
};

/** An admin no report is hidden from. */
const VIEWER = crypto.randomUUID();

const find = async (tx: Db, id: string) => (await listIncidents(tx, VIEWER)).find((incident) => incident.id === id);

describe("incident reports", () => {
  test("a report sent after admins deleted questions keeps only what was asked", async () => {
    await inRolledBackTransaction(async (tx) => {
      const alan = await account(tx, "Alan");
      const without: IncidentAnswers = {
        ...answers,
        contactBy: null,
        phone: null,
        occurredOn: null,
        occurredTime: null,
        place: null,
        placeOther: null,
        types: [],
        typesOther: null,
        affected: null,
        affectedRoles: [],
        othersRoles: [],
        resolutionAttempted: null,
        resolved: null,
        preferences: [],
      };
      const id = await submitIncident(tx, alan.id, without);
      expect(await find(tx, id)).toMatchObject(without);
    });
  });

  test("a report keeps every answer and notifies only other active admins, without its answers", async () => {
    await inRolledBackTransaction(async (tx) => {
      const alan = await account(tx, "Alan");
      const ada = await account(tx, "Ada");
      const lin = await account(tx, "Lin", true);
      const mae = await account(tx, "Mae", true);
      await tx`update public.profiles set deactivated_at = now() where id = ${mae.id}`;

      const id = await submitIncident(tx, alan.id, answers);
      expect(await find(tx, id)).toMatchObject({ ...answers, reporterId: alan.id, reporterName: "Alan", reporterEmail: alan.email, addressedAt: null });

      expect(await listNotifications(tx, lin.id)).toMatchObject([
        { kind: "incident", actorName: "Alan", excerpt: "", report: null, incident: { id, addressedAt: null } },
      ]);
      expect(await countUnseenNotifications(tx, lin.id)).toBe(1);
      for (const other of [alan, ada, mae]) expect(await listNotifications(tx, other.id)).toEqual([]);

      const own = await submitIncident(tx, lin.id, answers);
      expect((await listNotifications(tx, lin.id)).some((n) => n.incident?.id === own)).toBe(false);

      // Someone who stops being an admin stops seeing them.
      await tx`delete from public.admin_permissions where profile_id = ${lin.id}`;
      expect(await listNotifications(tx, lin.id)).toEqual([]);
      expect(await countUnseenNotifications(tx, lin.id)).toBe(0);
    });
  });

  test("the first admin to address a report is recorded, and the Archive logs both steps", async () => {
    await inRolledBackTransaction(async (tx) => {
      const alan = await account(tx, "Alan");
      const lin = await account(tx, "Lin", true);
      const mae = await account(tx, "Mae", true);
      const id = await submitIncident(tx, alan.id, answers);

      expect(await addressIncident(tx, { incidentId: id, adminId: mae.id, how: "Spoke with everyone" })).toBe(true);
      expect(await addressIncident(tx, { incidentId: id, adminId: lin.id, how: "Something else" })).toBe(false);
      expect(await find(tx, id)).toMatchObject({ addressedByName: "Mae", howAddressed: "Spoke with everyone" });
      expect((await listNotifications(tx, lin.id))[0]!.incident).toMatchObject({ addressedByName: "Mae" });

      const [log] = await tx`select count(*)::int as count from public.change_log where row_id = ${id}`;
      expect(log!.count).toBe(2);
    });
  });

  test("the record outlasts the accounts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const alan = await account(tx, "Alan");
      const mae = await account(tx, "Mae", true);
      const id = await submitIncident(tx, alan.id, answers);
      await addressIncident(tx, { incidentId: id, adminId: mae.id, how: "Spoke with everyone" });
      await tx`delete from auth.users where id in ${tx([alan.id, mae.id])}`;
      expect(await find(tx, id)).toMatchObject({
        ...answers, reporterId: null, reporterName: "Alan", reporterEmail: alan.email, addressedByName: "Mae", howAddressed: "Spoke with everyone",
      });
    });
  });

  test("tags are the members named with @ who are still in the answer", async () => {
    await inRolledBackTransaction(async (tx) => {
      const lin = await account(tx, "Lin", true);
      const mae = await account(tx, "Mae", true);
      const form = new FormData();
      for (const id of [lin.id, mae.id, "not-an-id"]) form.append("othersNamesMention", id);
      form.append("witnessesMention", mae.id);
      const value = { ...answers, othersNames: "@Lin and a stranger", witnesses: "Nobody" };
      expect(await readIncidentTags(tx, value, form)).toEqual({
        tags: { affectedMentions: [], othersMentions: [{ id: lin.id, name: "Lin" }], witnessMentions: [] },
        lost: ["othersNames", "witnesses"],
      });
    });
  });

  // The report goes straight into the table: sending one locks every admin, which a held snapshot
  // can't do once another run has deleted one of them.
  test("a report counts as open until it's addressed, except to admins it's hidden from", async () => {
    await inRolledBackTransaction(async (tx) => {
      await holdSnapshot(tx);
      const lin = await account(tx, "Lin", true);
      const mae = await account(tx, "Mae", true);
      const counts = async () => [await countOpenIncidents(tx, lin.id), await countOpenIncidents(tx, mae.id)];
      const [forLin, forMae] = await counts() as [number, number];
      const [report] = await tx<{ id: string }[]>`
        insert into public.incident_reports (reporter_name, occurred_zone, types, affected_roles, others_roles, description, preferences, hidden_from)
        values ('Alan', 'UTC', '{}', '{}', '{}', 'What happened', '{}', ${[lin.id]}::uuid[]) returning id
      `;
      expect(await counts()).toEqual([forLin, forMae + 1]);
      expect(await addressIncident(tx, { incidentId: report!.id, adminId: mae.id, how: "Spoke with Alan" })).toBe(true);
      expect(await counts()).toEqual([forLin, forMae]);
    });
  });

  test("an admin tagged under any question can't address the report, though it isn't hidden from them", async () => {
    await inRolledBackTransaction(async (tx) => {
      await holdSnapshot(tx);
      const mae = await account(tx, "Mae", true);
      for (const column of ["affected_mentions", "others_mentions", "witness_mentions"]) {
        const lin = await account(tx, "Lin", true);
        const [report] = await tx<{ id: string }[]>`
          insert into public.incident_reports (reporter_name, occurred_zone, types, affected_roles, others_roles, description, preferences, ${tx(column)})
          values ('Alan', 'UTC', '{}', '{}', '{}', 'What happened', '{}', ${tx.json([{ id: lin.id, name: "Lin" }])}) returning id
        `;
        const seen = (await listIncidents(tx, lin.id)).find((i) => i.id === report!.id)!;
        expect([isTaggedIn(seen, lin.id), isTaggedIn(seen, mae.id)]).toEqual([true, false]);
        expect(await addressIncident(tx, { incidentId: report!.id, adminId: lin.id, how: "Myself" })).toBe(false);
        expect(await addressIncident(tx, { incidentId: report!.id, adminId: mae.id, how: "Spoke with Lin" })).toBe(true);
      }
    });
  });

  test("a private report is hidden from the admins it tags, everywhere they'd see it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const alan = await account(tx, "Alan");
      const lin = await account(tx, "Lin", true);
      const mae = await account(tx, "Mae", true);
      await tx`select set_config('app.actor', ${alan.id}, true)`;
      const tagged = withTags({ ...answers, othersNames: "@Lin", private: true }, {
        affectedMentions: [], othersMentions: [{ id: lin.id, name: "Lin" }], witnessMentions: [],
      });
      if (!tagged.ok) throw new Error("Should be valid");
      const id = await submitIncident(tx, alan.id, tagged.value);

      expect((await listIncidents(tx, lin.id)).some((i) => i.id === id)).toBe(false);
      expect(await listNotifications(tx, lin.id)).toEqual([]);
      expect(await addressIncident(tx, { incidentId: id, adminId: lin.id, how: "Myself" })).toBe(false);
      const archive = async (viewer: string) =>
        (await listArchive(tx, readArchiveFilters(new URLSearchParams({ kind: "incident_reports", actor: alan.id })), viewer)).entries.length;
      expect(await archive(lin.id)).toBe(0);

      // Every other admin sees it as usual.
      expect(await listIncidents(tx, mae.id)).toContainEqual(
        expect.objectContaining({ id, private: true, hiddenFrom: [lin.id], othersMentions: [{ id: lin.id, name: "Lin" }] }),
      );
      expect(await listNotifications(tx, mae.id)).toMatchObject([{ kind: "incident", incident: { id } }]);
      expect(await archive(mae.id)).toBe(1);
      expect(await addressIncident(tx, { incidentId: id, adminId: mae.id, how: "Spoke with Alan" })).toBe(true);
      expect(await archive(lin.id)).toBe(0);
    });
  });
});
