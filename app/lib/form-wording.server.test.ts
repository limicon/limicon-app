import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { NO_ADDITIONS, type FormAdditions } from "./form-builder";
import { wordingFor } from "./form-wording";
import { getMemberForm, getShownForm, hiddenForms, listFormEdits, saveMemberForm } from "./form-wording.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function admin(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`member-forms-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = 'Ada', last_name = 'Lovelace' where id = ${user!.id}`;
  return user!.id;
}

const additions: FormAdditions = {
  hidden: ["oneWord"],
  slots: {
    harvest: {
      questions: [{ id: "q00000001", kind: "short", label: "Who did you meet?", help: "", required: false, options: [] }],
      sections: [{ id: "s00000001", heading: "More", intro: "", showIf: null, questions: [] }],
    },
  },
};

describe("saving a members' form", () => {
  test("members see what was saved, the list counts it and says who saved it, and saving again replaces it", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.member_forms`;
      const ada = await admin(tx);
      expect(await getMemberForm(tx, "harvest")).toEqual({ wording: wordingFor("harvest", null), additions: NO_ADDITIONS, shown: true });
      expect((await listFormEdits(tx)).map((f) => [f.id, f.edited, f.added])).toEqual([
        ["host-session", 0, 0],
        ["host-feedback", 0, 0],
        ["harvest", 0, 0],
        ["session-content", 0, 0],
        ["incident", 0, 0],
        ["stitchfest", 0, 0],
        ["contact", 0, 0],
        ["co-creation", 0, 0],
      ]);

      await saveMemberForm(tx, "harvest", { takeaway: "What stays with you?", oneWord: "One word for it?" }, additions, ada);
      const saved = await getMemberForm(tx, "harvest");
      expect(saved.wording.takeaway).toBe("What stays with you?");
      expect(saved.additions).toEqual({ ...additions, deletedSections: [], required: {} });
      const harvest = (await listFormEdits(tx)).find((f) => f.id === "harvest")!;
      expect(harvest).toMatchObject({ edited: 2, added: 1, sections: 1, hidden: 1, updatedBy: "Ada Lovelace" });

      await saveMemberForm(tx, "harvest", { oneWord: "One word for it?" }, NO_ADDITIONS, ada);
      expect((await getMemberForm(tx, "harvest")).wording.takeaway).toBe(wordingFor("harvest", null).takeaway);
      expect((await listFormEdits(tx)).find((f) => f.id === "harvest")).toMatchObject({ edited: 1, added: 0, hidden: 0 });

      const [logged] = await tx<{ count: number }[]>`
        select count(*)::int as count from public.change_log
        where table_name = 'member_forms' and row_id = 'harvest' and action in ('insert', 'update') and txid = txid_current()
      `;
      expect(logged!.count).toBe(2);
    });
  });

  test("a hidden form sends members to Home, and Host a Session can't be hidden", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`delete from public.member_forms`;
      const ada = await admin(tx);
      expect(await hiddenForms(tx)).toEqual([]);
      expect((await getShownForm(tx, "incident")).shown).toBe(true);

      await saveMemberForm(tx, "incident", {}, NO_ADDITIONS, ada, false);
      await saveMemberForm(tx, "host-session", {}, NO_ADDITIONS, ada, false);
      expect(await hiddenForms(tx)).toEqual(["incident"]);
      expect((await listFormEdits(tx)).map((f) => [f.id, f.shown])).toEqual([
        ["host-session", true],
        ["host-feedback", true],
        ["harvest", true],
        ["session-content", true],
        ["incident", false],
        ["stitchfest", true],
        ["contact", true],
        ["co-creation", true],
      ]);
      const sent = await getShownForm(tx, "incident").then(() => null, (thrown: unknown) => thrown);
      expect(sent).toBeInstanceOf(Response);
      expect((sent as Response).headers.get("Location")).toBe("/members?closed=incident");

      await saveMemberForm(tx, "incident", {}, NO_ADDITIONS, ada, true);
      expect(await hiddenForms(tx)).toEqual([]);
    });
  });
});
