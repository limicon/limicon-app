import { expect, test } from "vitest";

import { inviteAdmin } from "./admin.server";
import { getPrivileges, setAdminTeams, setUserRoles } from "./admin-roles.server";
import type { Db } from "./db.server";
import { addToGroup, createGroup, deleteGroup, findGroupByName, getGroup, listGroupPeople, listGroups, removeFromGroup, renameGroup } from "./inbox-groups.server";
import { createComposedThread, getThread } from "./inbox.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, first: string) {
  const email = `group-test-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated', now()) returning id
  `;
  await tx`update public.profiles set first_name = ${first} where id = ${user!.id}`;
  return { id: user!.id, email };
}

test("the two teams are there from the start, found by any part of their name, and hold whoever is on the team", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await account(tx, "Ada");
    await setUserRoles(tx, ada.id, ["full"], ada.id);
    const invited = `group-test-${crypto.randomUUID()}@example.org`;
    const team = (await findGroupByName(tx, " organizing  TEAM"))!;
    expect(team.name).toBe("Organizing Team");
    expect((await listGroups(tx, "organizing")).map((g) => g.name)).toContain("Organizing Team");
    expect((await listGroups(tx, "tech")).map((g) => g.name)).toContain("Tech Team");
    const emails = async () => (await listGroupPeople(tx, team.id)).map((p) => p.email);
    expect(await emails()).not.toContain(ada.email);

    // Ticking the team adds someone; saving roles without its boxes changes nothing; unticking takes them out.
    const tech = (await findGroupByName(tx, "tech team"))!;
    // Only someone on the Organizing Team puts people on it.
    const org = await account(tx, "Org");
    await setUserRoles(tx, org.id, ["full"], org.id);
    await tx`update public.admin_permissions set teams = '{organizing}' where profile_id = ${org.id}`;
    expect(await setUserRoles(tx, ada.id, ["full"], ada.id, undefined, ["organizing"])).toMatchObject({ ok: false, problem: expect.stringContaining("Only someone on") });
    expect(await setAdminTeams(tx, { profileId: ada.id }, ["organizing"], ada.id)).toBe("organizing-only");
    expect(await inviteAdmin(tx, { email: ada.email, permission: "full", invitedBy: ada.id, teams: ["organizing"] })).toBe("organizing-only");
    expect(await setAdminTeams(tx, { profileId: org.id }, [], ada.id)).toBe("organizing-only");
    expect([...(await getPrivileges(tx, ada.id))]).not.toContain("organizing");
    expect([...(await getPrivileges(tx, org.id))]).toContain("organizing");
    expect(await setUserRoles(tx, ada.id, ["full"], org.id, undefined, ["organizing"])).toEqual({ ok: true });
    expect(await emails()).toContain(ada.email);
    expect((await listGroupPeople(tx, tech.id)).map((p) => p.email)).not.toContain(ada.email);
    await setUserRoles(tx, ada.id, ["full", "bookkeeper"], ada.id);
    expect(await emails()).toContain(ada.email);
    await setUserRoles(tx, ada.id, ["full", "bookkeeper"], ada.id, undefined, ["tech"]);
    expect(await emails()).not.toContain(ada.email);
    expect((await listGroupPeople(tx, tech.id)).map((p) => p.email)).toContain(ada.email);

    // Someone invited is in the group before their first sign-in, and once after it.
    expect(await inviteAdmin(tx, { email: invited, permission: "full", invitedBy: org.id, teams: ["organizing"] })).toBe("invited");
    expect(await inviteAdmin(tx, { email: invited, permission: "full", invitedBy: org.id, teams: ["organizing"] })).toBe("already");
    expect(await emails()).toContain(invited);
    const [joined] = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), ${invited}, 'authenticated', 'authenticated', now()) returning id
    `;
    expect((await emails()).filter((e) => e === invited)).toEqual([invited]);
    // Adding an admin again with another team puts them on both.
    expect(await inviteAdmin(tx, { email: invited, permission: "full", invitedBy: ada.id, teams: ["tech"] })).toBe("teams");
    expect(await emails()).toContain(invited);
    expect((await listGroupPeople(tx, tech.id)).map((p) => p.email)).toContain(invited);
    // Losing the Admin role takes them off their teams, and a team's group can't be deleted.
    expect(await setUserRoles(tx, joined!.id, [], joined!.id, "Stepping down")).toEqual({ ok: true });
    expect(await emails()).not.toContain(invited);
    expect(await deleteGroup(tx, team.id)).toBe(false);

    await setAdminTeams(tx, { profileId: ada.id }, ["organizing"], org.id);
    expect(await emails()).toContain(ada.email);
    await tx`update public.profiles set deactivated_at = now() where id = ${ada.id}`;
    expect(await emails()).not.toContain(ada.email);
  });
});

test("a group holds accounts and plain addresses once each, and its emails outlive it", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await account(tx, "Ada");
    const name = `Helpers ${crypto.randomUUID().slice(0, 8)}`;
    const made = await createGroup(tx, name, ada.id);
    if (made === "duplicate") throw new Error(made);
    expect(await createGroup(tx, name.toUpperCase(), ada.id)).toBe("duplicate");
    expect(await renameGroup(tx, made.id, "organizing TEAM")).toBe("duplicate");

    expect(await addToGroup(tx, made.id, ada.email)).toBe("added");
    expect(await addToGroup(tx, made.id, ada.email)).toBe("already");
    expect(await addToGroup(tx, made.id, "outside@example.org")).toBe("added");
    expect(await listGroupPeople(tx, made.id)).toEqual([
      { key: ada.id, name: "Ada", email: ada.email },
      { key: "outside@example.org", name: null, email: "outside@example.org" },
    ]);
    expect(await getGroup(tx, made.id)).toMatchObject({ name, people: 2 });
    expect(await removeFromGroup(tx, made.id, "outside@example.org")).toBe(true);
    expect(await removeFromGroup(tx, made.id, "outside@example.org")).toBe(false);

    const thread = await createComposedThread(tx, ada.id, { to: name, subject: "Hello", topic: "other", body: "Hi", bodyRich: null }, { id: made.id, name });
    expect(await getThread(tx, thread.id, ada.id)).toMatchObject({ correspondentName: name, group: { id: made.id, name, deleted: false } });
    expect(await deleteGroup(tx, made.id)).toBe(true);
    expect(await getGroup(tx, made.id)).toBeNull();
    expect(await listGroupPeople(tx, made.id)).toEqual([]);
    expect(await getThread(tx, thread.id, ada.id)).toMatchObject({ group: { name, deleted: true } });
    // The name is free again.
    expect(await createGroup(tx, name, ada.id)).not.toBe("duplicate");
  });
});
