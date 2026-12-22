import { describe, expect, test } from "vitest";

import { addContact, countContacts, listContacts, removeContact } from "./mailing-list.server";
import { connectTestDb, holdSnapshot } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

describe("the mailing list", () => {
  test("keeps each address once, filling in a missing name", async () => {
    await inRolledBackTransaction(async (tx) => {
      await holdSnapshot(tx);
      const before = await countContacts(tx);
      expect(await addContact(tx, { email: "ada@example.org", name: null }, "signup")).toBe(true);
      expect(await addContact(tx, { email: "ada@example.org", name: "Ada" }, "signup")).toBe(false);
      expect(await addContact(tx, { email: "ada@example.org", name: "Someone else" }, "admin")).toBe(false);
      expect(await countContacts(tx)).toBe(before + 1);
      const [ada] = await listContacts(tx, "ada@example");
      expect(ada).toMatchObject({ email: "ada@example.org", name: "Ada", source: "signup" });
    });
  });

  test("searches addresses and names, and removes", async () => {
    await inRolledBackTransaction(async (tx) => {
      await addContact(tx, { email: "bo@example.org", name: "Bo Percent%" }, "admin");
      await addContact(tx, { email: "cy@example.org", name: null }, "signup");
      expect((await listContacts(tx, "percent%")).map((c) => c.email)).toEqual(["bo@example.org"]);
      expect((await listContacts(tx, "%")).map((c) => c.email)).toEqual(["bo@example.org"]);
      const [cy] = await listContacts(tx, "cy@example.org");
      expect(await removeContact(tx, cy!.id)).toBe(true);
      expect(await listContacts(tx, "cy@example.org")).toEqual([]);
      expect(await removeContact(tx, cy!.id)).toBe(false);
    });
  });
});
