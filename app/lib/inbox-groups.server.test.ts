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

test("the two teams are there from the start, found by any part of their name, and a role puts nobody in them", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await account(tx, "Ada");
    await setUserRoles(tx, ada.id, ["full"], ada.id);
    const team = (await findGroupByName(tx, " limicon  ORGANIZING team"))!;
    expect(team.name).toBe("Limicon Organizing Team");
    expect((await listGroups(tx, "organizing")).map((g) => g.name)).toContain("Limicon Organizing Team");
    expect((await listGroups(tx, "tech")).map((g) => g.name)).toContain("Limicon Tech Team");
    const emails = async () => (await listGroupPeople(tx, team.id)).map((p) => p.email);
    expect(await emails()).not.toContain(ada.email);
    await addToGroup(tx, team.id, ada.email);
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
    expect(await renameGroup(tx, made.id, "limicon organizing TEAM")).toBe("duplicate");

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
