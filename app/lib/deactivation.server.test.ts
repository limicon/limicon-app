import { describe, expect, test } from "vitest";

import { getUserRoles, listRoleRemovals, setUserRoles } from "./admin-roles.server";
import { getUser } from "./admin-users.server";
import { inviteAdmin } from "./admin.server";
import { asActor, type Db } from "./db.server";
import { deactivateAccount, isOnlyAdmin, reactivateAccount } from "./deactivation.server";
import { getMembership } from "./membership.server";
import { hostIsDeactivated } from "./sessions.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { sql, inRolledBackTransaction } = connectTestDb();

async function newAccount(tx: Db, firstName: string) {
  const [user] = await tx<{ id: string; email: string }[]>`
    insert into auth.users (id, email, aud, role, email_confirmed_at, raw_user_meta_data)
    values (gen_random_uuid(), ${`deactivation-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated', now(),
            ${tx.json({ given_name: firstName })})
    returning id, email
  `;
  return user!;
}

async function newEdition(tx: Db) {
  const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2096) returning id`;
  return Number(edition!.id);
}

/** A complete session starting `inHours` from now and lasting an hour. */
async function newSession(tx: Db, editionId: number, hosts: { host: string; coHost?: string }, inHours: number, published = true) {
  const [row] = await tx<{ id: string }[]>`
    insert into public.sessions (edition_id, title, session_types, starts_at, ends_at, time_zone, published)
    values (${editionId}, 'Test session', '{dialog}', now() + ${`${inHours} hours`}::interval,
            now() + ${`${inHours + 1} hours`}::interval, 'UTC', ${published})
    returning id
  `;
  await tx`insert into public.session_hosts (session_id, profile_id, role) values (${row!.id}, ${hosts.host}, 'host')`;
  if (hosts.coHost) await tx`insert into public.session_hosts (session_id, profile_id, role) values (${row!.id}, ${hosts.coHost}, 'co-host')`;
  return row!.id;
}

async function state(tx: Db, sessionId: string) {
  const [row] = await tx<{ published: boolean; rsvps: number; hosts: string[] }[]>`
    select s.published, (select count(*)::int from public.session_rsvps r where r.session_id = s.id) as rsvps,
           array(select h.profile_id::text from public.session_hosts h where h.session_id = s.id order by h.role desc) as hosts
    from public.sessions s where s.id = ${sessionId}
  `;
  return row!;
}

describe("deactivateAccount", () => {
  test("takes hosted sessions that haven't ended off the calendar, and keeps ended ones as they were", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await newEdition(tx);
      const [bo, cy, di] = [(await newAccount(tx, "Bo")).id, (await newAccount(tx, "Cy")).id, (await newAccount(tx, "Di")).id];
      const upcoming = await newSession(tx, editionId, { host: bo, coHost: cy }, 24);
      const underway = await newSession(tx, editionId, { host: bo }, -0.5);
      const ended = await newSession(tx, editionId, { host: bo, coHost: cy }, -24);
      const draft = await newSession(tx, editionId, { host: bo }, 24, false);
      const cohosted = await newSession(tx, editionId, { host: cy, coHost: bo }, 24);
      const cohostedEnded = await newSession(tx, editionId, { host: cy, coHost: bo }, -24);
      for (const id of [upcoming, underway, ended, cohosted]) {
        await tx`insert into public.session_rsvps (session_id, profile_id, status) values (${id}, ${di}, 'registered')`;
      }

      expect(await deactivateAccount(tx, { profileId: bo, by: bo })).toEqual({ ok: true });

      // Off the calendar, but kept as drafts with their hosts.
      expect(await state(tx, upcoming)).toEqual({ published: false, rsvps: 0, hosts: [bo, cy] });
      expect(await state(tx, underway)).toEqual({ published: false, rsvps: 0, hosts: [bo] });
      expect(await state(tx, draft)).toEqual({ published: false, rsvps: 0, hosts: [bo] });
      expect(await state(tx, ended)).toEqual({ published: true, rsvps: 1, hosts: [bo, cy] });
      // Someone else's session goes on without them.
      expect(await state(tx, cohosted)).toEqual({ published: true, rsvps: 1, hosts: [cy] });
      expect(await state(tx, cohostedEnded)).toEqual({ published: true, rsvps: 0, hosts: [cy, bo] });

      // Its co-host can't put it back on the calendar while the host is deactivated.
      expect(await hostIsDeactivated(tx, upcoming)).toBe(true);
      expect(await hostIsDeactivated(tx, cohosted)).toBe(false);
      await reactivateAccount(tx, bo);
      expect(await hostIsDeactivated(tx, upcoming)).toBe(false);
      expect((await state(tx, upcoming)).published).toBe(false);
    });
  });

  test("cancels RSVPs and waitlist spots for sessions that haven't ended, and fills the freed places", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await newEdition(tx);
      const [bo, cy, di, ed] = [
        (await newAccount(tx, "Bo")).id, (await newAccount(tx, "Cy")).id, (await newAccount(tx, "Di")).id, (await newAccount(tx, "Ed")).id,
      ];
      const full = await newSession(tx, editionId, { host: cy }, 24);
      const waiting = await newSession(tx, editionId, { host: cy }, 24);
      const underway = await newSession(tx, editionId, { host: cy }, -0.5);
      const ended = await newSession(tx, editionId, { host: cy }, -24);
      await tx`update public.sessions set max_participants = 1, waitlist_enabled = true where id = any (${[full, waiting]}::uuid[])`;
      const add = (sessionId: string, profileId: string, status: string, order: number) =>
        tx`insert into public.session_rsvps (session_id, profile_id, status, created_at)
           values (${sessionId}, ${profileId}, ${status}, now() + ${`${order} minutes`}::interval)`;
      await add(full, bo, "registered", 1);
      await add(full, di, "waitlisted", 2);
      await add(full, ed, "waitlisted", 3);
      await add(waiting, di, "registered", 1);
      await add(waiting, bo, "waitlisted", 2);
      await add(waiting, ed, "waitlisted", 3);
      await add(underway, bo, "registered", 1);
      await add(ended, bo, "registered", 1);

      expect(await deactivateAccount(tx, { profileId: bo, by: bo })).toEqual({ ok: true });

      const rsvps = async (id: string) =>
        (await tx<{ who: string; status: string }[]>`
          select profile_id as who, status from public.session_rsvps where session_id = ${id} order by created_at
        `).map((r) => [r.who, r.status]);
      expect(await rsvps(full)).toEqual([[di, "registered"], [ed, "waitlisted"]]);
      expect(await rsvps(waiting)).toEqual([[di, "registered"], [ed, "waitlisted"]]);
      expect(await rsvps(underway)).toEqual([]);
      expect(await rsvps(ended)).toEqual([[bo, "registered"]]);

      await reactivateAccount(tx, bo);
      expect(await rsvps(full)).toEqual([[di, "registered"], [ed, "waitlisted"]]);
    });
  });

  test("removes every role with the reason, for a member's own deactivation and an admin's", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await newEdition(tx);
      const ada = await newAccount(tx, "Ada");
      const bo = await newAccount(tx, "Bo");
      await tx`insert into public.admin_roles (key, name, privileges) values ('deactivation_test', 'Greeters', '{website}')`;
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${bo.id}, ${editionId}, 'paid')`;
      await setUserRoles(tx, ada.id, ["full"], ada.id);
      await setUserRoles(tx, bo.id, ["bookkeeper", "deactivation_test"], ada.id);

      expect(await deactivateAccount(tx, { profileId: bo.id, by: bo.id })).toEqual({ ok: true });
      expect(await getUserRoles(tx, bo.id)).toEqual([]);
      const removals = await listRoleRemovals(tx, { profileId: bo.id });
      expect(removals.map((r) => [r.roleName, r.reason, r.removedBy]).sort()).toEqual([
        ["Bookkeeper", "Account was deactivated", "Bo"],
        ["Greeters", "Account was deactivated", "Bo"],
      ]);
      expect(await getMembership(tx, bo.id)).toMatchObject({ status: "deactivated", isAdmin: false, selfDeactivated: true });
      const closed = await getUser(tx, bo.id, editionId);
      expect(closed).toMatchObject({ firstName: "Bo", selfDeactivated: true, deactivatedAt: expect.any(Date) });
      expect(closed!.tickets).toHaveLength(1);

      // Deactivating again leaves the first record alone, and no role can be given meanwhile.
      expect(await deactivateAccount(tx, { profileId: bo.id, by: ada.id })).toMatchObject({ ok: false });
      expect(await setUserRoles(tx, bo.id, ["bookkeeper"], ada.id)).toMatchObject({ ok: false, problem: expect.stringContaining("Reactivate") });
      expect(await inviteAdmin(tx, { email: bo.email, permission: "bookkeeper", invitedBy: ada.id })).toBe("deactivated");
      expect(await getUserRoles(tx, bo.id)).toEqual([]);

      // Reactivating opens the account again, without its roles.
      await reactivateAccount(tx, bo.id);
      expect(await getMembership(tx, bo.id)).toMatchObject({ status: "member", isAdmin: false, selfDeactivated: false });
      expect(await getUser(tx, bo.id, editionId)).toMatchObject({ deactivatedAt: null, deactivatedBy: null, permissions: [] });

      // An admin's deactivation names the admin.
      await setUserRoles(tx, bo.id, ["bookkeeper"], ada.id);
      expect(await deactivateAccount(tx, { profileId: bo.id, by: ada.id })).toEqual({ ok: true });
      expect(await getMembership(tx, bo.id)).toMatchObject({ status: "deactivated", selfDeactivated: false });
      expect(await getUser(tx, bo.id, editionId)).toMatchObject({ deactivatedBy: "Ada", selfDeactivated: false });
      expect((await listRoleRemovals(tx, { profileId: bo.id })).filter((r) => r.removedBy === "Ada")).toMatchObject([
        { roleName: "Bookkeeper", reason: "Account was deactivated" },
      ]);
    });
  });

  test("admins can deactivate themselves but not each other, and the only active admin can't", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await newEdition(tx);
      await tx`delete from public.admin_permissions where permission = 'full'`;
      const ada = (await newAccount(tx, "Ada")).id;
      const bo = (await newAccount(tx, "Bo")).id;
      await setUserRoles(tx, ada, ["full"], ada);
      await setUserRoles(tx, bo, ["full"], ada);
      const session = await newSession(tx, editionId, { host: bo }, 24);

      // A refusal changes nothing.
      expect(await deactivateAccount(tx, { profileId: bo, by: ada })).toMatchObject({ ok: false, problem: expect.stringContaining("someone else") });
      expect(await getUserRoles(tx, bo)).toEqual(["full"]);
      expect((await state(tx, session)).published).toBe(true);

      expect(await isOnlyAdmin(tx, ada)).toBe(false);
      expect(await deactivateAccount(tx, { profileId: ada, by: ada })).toEqual({ ok: true });
      expect(await getUserRoles(tx, ada)).toEqual([]);

      expect(await isOnlyAdmin(tx, bo)).toBe(true);
      expect(await deactivateAccount(tx, { profileId: bo, by: bo })).toMatchObject({ ok: false, problem: expect.stringContaining("only admin") });
      expect((await state(tx, session)).published).toBe(true);

      // A deactivated account that still holds Admin doesn't count as another admin.
      await tx`insert into public.admin_permissions (profile_id, permission) values (${ada}, 'full')`;
      expect(await getMembership(tx, ada)).toMatchObject({ status: "deactivated", isAdmin: false });
      expect(await isOnlyAdmin(tx, bo)).toBe(true);
      expect(await setUserRoles(tx, bo, [], bo, "Stepping down")).toMatchObject({ ok: false, problem: expect.stringContaining("only admin") });
    });
  });

  test("works inside a form post's transaction, and goes back if the post fails", async () => {
    const bo = await newAccount(sql, "Bo");
    try {
      const response = await asActor(sql, bo.id, async (tx) => {
        expect(await deactivateAccount(tx, { profileId: bo.id, by: bo.id })).toEqual({ ok: true });
        expect((await getMembership(tx, bo.id)).status).toBe("deactivated");
        return new Response(null, { status: 500 });
      });
      expect(response.status).toBe(500);
      expect((await sql`select deactivated_at from public.profiles where id = ${bo.id}`)[0]!.deactivated_at).toBeNull();
    } finally {
      await sql`delete from auth.users where id = ${bo.id}`;
    }
  });
});
