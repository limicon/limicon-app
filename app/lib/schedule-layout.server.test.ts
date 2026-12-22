import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { getScheduleLayout, saveScheduleLayout, scheduleLayoutCounts } from "./schedule-layout.server";
import { connectTestDb, holdSnapshot } from "./test-db";

const { inRolledBackTransaction } = connectTestDb();

async function member(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`l-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

describe("schedule layout", () => {
  test("is unpicked at first, then remembers the last pick", async () => {
    await inRolledBackTransaction(async (tx) => {
      const id = await member(tx);
      expect(await getScheduleLayout(tx, id)).toBeNull();
      await saveScheduleLayout(tx, id, "month");
      await saveScheduleLayout(tx, id, "3day");
      expect(await getScheduleLayout(tx, id)).toBe("3day");
    });
  });

  test("counts members by their layout", async () => {
    await inRolledBackTransaction(async (tx) => {
      await holdSnapshot(tx);
      const before = await scheduleLayoutCounts(tx);
      const [a, b] = [await member(tx), await member(tx)];
      await member(tx);
      await saveScheduleLayout(tx, a, "month");
      await saveScheduleLayout(tx, b, "month");
      const after = await scheduleLayoutCounts(tx);
      expect(after.month - before.month).toBe(2);
      expect(after.unpicked - before.unpicked).toBe(1);
    });
  });
});
