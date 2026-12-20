import { expect, test } from "vitest";

import {
  addCustomForm,
  addCustomFormResponse,
  deleteCustomForm,
  getCustomForm,
  listCustomFormResponses,
  listCustomForms,
  saveCustomForm,
} from "./custom-forms.server";
import type { Db } from "./db.server";
import { CUSTOM_SLOT, NO_ADDITIONS, type FormAdditions } from "./form-builder";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function person(tx: Db, first: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`custom-forms-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  await tx`update public.profiles set first_name = ${first}, last_name = 'Tester' where id = ${user!.id}`;
  return user!.id;
}

const additions: FormAdditions = {
  hidden: [],
  slots: { [CUSTOM_SLOT]: { questions: [{ id: "q00000001", kind: "short", label: "Which days?", help: "", required: true, options: [] }], sections: [] } },
};

test("a new form gets an address from its title, keeps it when renamed, and lists its answers", async () => {
  await inRolledBackTransaction(async (tx) => {
    await tx`delete from public.custom_form_responses`;
    await tx`delete from public.custom_forms`;
    const ada = await person(tx, "Ada");
    const grace = await person(tx, "Grace");

    expect(await addCustomForm(tx, "Volunteer sign-up", "", ada)).toBe("volunteer-sign-up");
    expect(await addCustomForm(tx, "Volunteer sign-up", "Second", ada)).toBe("volunteer-sign-up-2");
    const form = (await getCustomForm(tx, "volunteer-sign-up"))!;
    // Hidden until an admin chooses Show, so members don't see a half-written form.
    expect(form).toMatchObject({ title: "Volunteer sign-up", additions: NO_ADDITIONS, shown: false, updatedBy: "Ada Tester", responses: 0 });

    await saveCustomForm(tx, form.id, { title: "Helpers", intro: "Thanks!", shown: true }, additions, ada);
    expect(await getCustomForm(tx, "volunteer-sign-up")).toMatchObject({ title: "Helpers", intro: "Thanks!", additions, shown: true });
    await saveCustomForm(tx, form.id, { title: "Helpers", intro: "Thanks!", shown: false }, additions, ada);
    expect((await getCustomForm(tx, "volunteer-sign-up"))!.shown).toBe(false);

    await addCustomFormResponse(tx, form.id, grace, [{ id: "q00000001", question: "Which days?", value: ["Friday"], answer: "Friday" }]);
    expect(await listCustomFormResponses(tx, form.id)).toEqual([
      {
        id: expect.any(String),
        name: "Grace Tester",
        email: expect.stringContaining("@example.org"),
        createdAt: expect.any(Date),
        answers: [{ id: "q00000001", question: "Which days?", value: ["Friday"], answer: "Friday" }],
      },
    ]);
    expect((await listCustomForms(tx)).map((f) => [f.slug, f.responses])).toEqual([
      ["volunteer-sign-up", 1],
      ["volunteer-sign-up-2", 0],
    ]);
  });
});

test("only a form nobody has answered can be deleted", async () => {
  await inRolledBackTransaction(async (tx) => {
    const ada = await person(tx, "Ada");
    const answered = (await getCustomForm(tx, await addCustomForm(tx, "Answered", "", ada)))!;
    const empty = (await getCustomForm(tx, await addCustomForm(tx, "Empty", "", ada)))!;
    await addCustomFormResponse(tx, answered.id, ada, []);

    expect(await deleteCustomForm(tx, answered.id)).toBe(false);
    expect(await deleteCustomForm(tx, empty.id)).toBe(true);
    expect(await getCustomForm(tx, "answered")).not.toBeNull();
    expect(await getCustomForm(tx, "empty")).toBeNull();
  });
});
