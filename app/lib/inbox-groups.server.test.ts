import { expect, test } from "vitest";

import { setUserRoles } from "./admin-roles.server";
import type { Db } from "./db.server";
import { addToGroup, createGroup, deleteGroup, findGroupByName, getGroup, listGroupPeople, listGroups, removeFromGroup, renameGroup } from "./inbox-groups.server";
import { createComposedThread, getThread } from "./inbox.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function account(tx: Db, first: string) {
  const email = `group-test-${crypto.randomUUID()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id
  `;
  await tx`update public.profiles set first_name = ${first} where id = ${user!.id}`;
  return { id: user!.id, email };
}

test("the Organizing Team holds everyone with a role, keeps out who's taken out, and can't be renamed or deleted", async () => {
  await inRolledBackTransaction(async (tx) => {
    // Other tests' admins in the local database stay out.
    await tx`delete from public.admin_permissions`;
    const [ada, bo, cy] = [await account(tx, "Ada"), await account(tx, "Bo"), await account(tx, "Cy")];
    const team = (await findGroupByName(tx, " limicon  ORGANIZING team"))!;
    expect(team).toMatchObject({ name: "Limicon Organizing Team", isTeam: true });
    expect((await listGroups(tx, "organizing")).map((g) => g.id)).toContain(team.id);
    expect((await listGroups(tx))[0]!.id).toBe(team.id);
    const emails = async () => (await listGroupPeople(tx, team.id)).map((p) => p.email);

    await setUserRoles(tx, ada.id, ["full"], ada.id);
    await setUserRoles(tx, bo.id, ["full"], ada.id);
    expect(await emails()).toEqual(expect.arrayContaining([ada.email, bo.email]));
    expect(await emails()).not.toContain(cy.email);

    // Taken out, Bo stays out though he still has his role, until he's added back.
    expect(await removeFromGroup(tx, team.id, bo.id)).toBe(true);
    expect(await emails()).not.toContain(bo.email);
    expect(await addToGroup(tx, team.id, bo.email)).toBe("added");
    expect(await emails()).toContain(bo.email);
    // Cy can be added without a role.
    expect(await addToGroup(tx, team.id, cy.email)).toBe("added");
    expect(await emails()).toContain(cy.email);
    await tx`update public.profiles set deactivated_at = now() where id = ${cy.id}`;
    expect(await emails()).not.toContain(cy.email);

    expect(await renameGroup(tx, team.id, "Something else")).toBe("not-found");
    expect(await deleteGroup(tx, team.id)).toBe(false);
  });
});

test("a group holds accounts and plain addresses once each, and its emails outlive it", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await account(tx, "Ada");
    const name = `Helpers ${crypto.randomUUID().slice(0, 8)}`;
    const made = await createGroup(tx, name, ada.id);
    if (made === "duplicate") throw new Error(made);
    expect(await createGroup(tx, name.toUpperCase(), ada.id)).toBe("duplicate");
    expect(await renameGroup(tx, made.id, "limicon organizing TEAM")).toBe("duplicate");

    expect(await addToGroup(tx, made.id, ada.email)).toBe("added");
    expect(await addToGroup(tx, made.id, ada.email)).toBe("already");
    expect(await addToGroup(tx, made.id, "outside@example.org")).toBe("added");
    expect(await listGroupPeople(tx, made.id)).toEqual([
      { key: ada.id, name: "Ada", email: ada.email, byRole: false },
      { key: "outside@example.org", name: null, email: "outside@example.org", byRole: false },
    ]);
    expect(await getGroup(tx, made.id)).toMatchObject({ name, people: 2, isTeam: false });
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
