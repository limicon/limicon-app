import { describe, expect, test } from "vitest";

import { listMemberLinks, saveMemberLinks } from "./admin.server";
import { readUserFilters } from "./admin-users";
import { setUserRoles } from "./admin-roles.server";
import { addUserNote, deleteUserNote, getUser, listUsers } from "./admin-users.server";
import type { Db } from "./db.server";
import { deactivateAccount } from "./deactivation.server";
import { addFaq, arrangeFaq, listAllFaq, listPublishedFaq } from "./faq.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

/** Runs `work` in a transaction that is always rolled back, so tests leave no rows behind. */
/** A tag only this test run's accounts carry, so searches ignore everyone else in the database. */
const tag = `t${crypto.randomUUID().slice(0, 8)}`;

async function newAccount(tx: Db, firstName: string) {
  const email = `${tag}-${firstName.toLowerCase()}@example.org`;
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role, raw_user_meta_data)
    values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated', ${tx.json({ given_name: firstName })})
    returning id
  `;
  return user!.id;
}

async function newEdition(tx: Db) {
  const [edition] = await tx<{ id: string }[]>`insert into public.editions (year) values (2099) returning id`;
  return Number(edition!.id);
}

const filters = (query: Record<string, string>) => readUserFilters(new URLSearchParams({ q: tag, ...query }));

describe("listUsers", () => {
  test("filters by ticket, role and account, and searches by email", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await newEdition(tx);
      const ada = await newAccount(tx, "Ada");
      const bo = await newAccount(tx, "Bo");
      const cy = await newAccount(tx, "Cy");
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${ada}, ${editionId}, 'paid')`;
      await setUserRoles(tx, bo, ["full"], ada);
      await deactivateAccount(tx, { profileId: cy, by: ada });

      const names = async (query: Record<string, string>) =>
        (await listUsers(tx, editionId, filters({ sort: "name", ...query }))).users.map((u) => u.name);

      expect(await names({})).toEqual(["Ada", "Bo"]);
      expect(await names({ ticket: "paid" })).toEqual(["Ada"]);
      expect(await names({ ticket: "none" })).toEqual(["Bo"]);
      expect(await names({ role: "admin" })).toEqual(["Bo"]);
      expect(await names({ account: "deactivated" })).toEqual(["Cy"]);
      expect(await names({ account: "all" })).toEqual(["Ada", "Bo", "Cy"]);
      expect((await listUsers(tx, editionId, filters({ account: "all" }))).total).toBe(3);

      const [row] = (await listUsers(tx, editionId, filters({ role: "admin" }))).users;
      expect(row).toMatchObject({ permissions: ["full"], ticketStatus: null, hostedSessions: 0 });
    });
  });
});

describe("one user", () => {
  test("shows tickets, roles and notes; only a note's author deletes it", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await newEdition(tx);
      const ada = await newAccount(tx, "Ada");
      const bo = await newAccount(tx, "Bo");
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${ada}, ${editionId}, 'comp')`;
      await setUserRoles(tx, ada, ["full"], bo);
      await addUserNote(tx, ada, bo, "Asked about a refund");

      const user = await getUser(tx, ada, editionId);
      expect(user).toMatchObject({
        firstName: "Ada",
        tickets: [{ year: 2099, status: "comp" }],
        permissions: [{ permission: "full", grantedBy: "Bo" }],
        notes: [{ body: "Asked about a refund", author: "Bo" }],
      });
      const noteId = user!.notes[0]!.id;
      expect(await deleteUserNote(tx, noteId, ada)).toBe(false);
      expect(await deleteUserNote(tx, noteId, bo)).toBe(true);
    });
  });
});

test("member links save in the order given, replacing the old ones", async () => {
  await inRolledBackTransaction(async (tx) => {
    const editionId = await newEdition(tx);
    await saveMemberLinks(tx, editionId, [{ label: "Miro", url: "https://miro.com/" }]);
    await saveMemberLinks(tx, editionId, [
      { label: "Castalia", url: "https://castalia.app/" },
      { label: "Miro", url: "https://miro.com/board" },
    ]);
    expect(await listMemberLinks(tx, editionId)).toEqual([
      { label: "Castalia", url: "https://castalia.app/" },
      { label: "Miro", url: "https://miro.com/board" },
    ]);
  });
});

test("the public FAQ shows only published entries, in the order and under the headlines admins set", async () => {
  await inRolledBackTransaction(async (tx) => {
    await tx`delete from public.faq_entries`;
    const by = await newAccount(tx, "Ada");
    const add = (question: string, published = true) => addFaq(tx, { question, answer: "Yes.", category: "about", published }, by);
    const first = await add("First?");
    await add("Draft?", false);
    const third = await add("Third?");
    expect((await listPublishedFaq(tx)).map((e) => e.question)).toEqual(["First?", "Third?"]);

    // As someone leaves it who opened the page before Draft? was added, and before another was deleted.
    await arrangeFaq(tx, [{ id: Number(third), category: "data" }, { id: 1e12, category: "about" }, { id: Number(first), category: "sessions" }]);
    await add("Later?");
    const all = await listAllFaq(tx);
    expect(all.filter((e) => e.question !== "Draft?").map((e) => [e.question, e.category])).toEqual([["Third?", "data"], ["First?", "sessions"], ["Later?", "about"]]);
    expect(all.find((e) => e.question === "Draft?")!.category).toBe("about");
    expect(all[0]!.updatedBy).toBe("Ada");
  });
});
