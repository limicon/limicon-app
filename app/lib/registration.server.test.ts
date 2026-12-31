import { expect, test } from "vitest";

import type { Db } from "./db.server";
import { DEFAULT_FIELDS, splitFields, type RegistrationValues } from "./registration-form";
import {
  getEarlierContact,
  getProgress,
  getRegistration,
  getRegistrationFields,
  hasReturningMembers,
  markQuestionsSaved,
  saveRegistration,
  saveRegistrationFields,
  saveTierChoice,
} from "./registration.server";
import { connectTestDb } from "./test-db";

const fields = DEFAULT_FIELDS;

// Runs against the local Supabase database, with the app's own connection options.
const { inRolledBackTransaction } = connectTestDb();

async function setUp(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`reg-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  const [edition] = await tx<{ id: number }[]>`insert into public.editions (year) values (2095) returning id`;
  return { userId: user!.id, editionId: Number(edition!.id) };
}

const values: RegistrationValues = {
  firstName: "Ada",
  lastName: "Lovelace",
  answers: { address: "1 Main St", city: "Toronto", country: "Canada", contribution: "Other gardeners" },
  checked: fields.filter((f) => f.kind === "checkbox").map((f) => f.key),
};

test("a new account has a blank registration and no progress", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    const input = await getRegistration(tx, userId, editionId, fields);
    expect(await getProgress(tx, userId, editionId)).toBeNull();
    expect(input.answers.city).toBe("");
    expect(input.answers.agree_code_of_conduct).toBe(false);
  });
});

test("saved answers come back, with names on the profile", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    await saveRegistration(tx, userId, editionId, values, fields);

    const input = await getRegistration(tx, userId, editionId, fields);
    expect(input).toMatchObject({ firstName: "Ada", lastName: "Lovelace", answers: { city: "Toronto", contribution: "Other gardeners", region: "" } });
    expect(input.answers.confirm_faq).toBe(true);
  });
});

test("saving again keeps when the person agreed and drops answers they cleared", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    await saveRegistration(tx, userId, editionId, values, fields);
    await tx`
      update public.registration_answers set answered_at = '2027-01-05T12:00:00Z'
      where profile_id = ${userId} and question = 'agree_code_of_conduct'
    `;

    const { contribution: _cleared, ...kept } = values.answers;
    await saveRegistration(tx, userId, editionId, { ...values, answers: kept }, fields);

    const rows = await tx<{ question: string; answeredAt: Date }[]>`
      select question, answered_at as "answeredAt" from public.registration_answers
      where profile_id = ${userId} and edition_id = ${editionId}
    `;
    expect(rows.map((r) => r.question)).not.toContain("contribution");
    const agreed = rows.find((r) => r.question === "agree_code_of_conduct")!;
    expect(agreed.answeredAt.toISOString()).toBe("2027-01-05T12:00:00.000Z");
  });
});

test("an edition's fields round-trip in order, and a removed field's answers stay stored", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    // A new edition with no fields of its own uses the default form.
    expect(await getRegistrationFields(tx, editionId)).toEqual(DEFAULT_FIELDS);
    await saveRegistration(tx, userId, editionId, values, fields);

    const shorter = fields.filter((f) => f.key !== "contribution");
    await saveRegistrationFields(tx, editionId, [shorter[1]!, shorter[0]!, ...shorter.slice(2)]);
    const stored = await getRegistrationFields(tx, editionId);
    expect(stored.map((f) => f.key).slice(0, 2)).toEqual([shorter[1]!.key, shorter[0]!.key]);
    expect(stored).toHaveLength(shorter.length);

    await saveRegistration(tx, userId, editionId, { ...values, answers: { city: "Toronto", country: "Canada" } }, stored);
    const [kept] = await tx`
      select answer from public.registration_answers where profile_id = ${userId} and question = 'contribution'
    `;
    expect(kept).toEqual({ answer: "Other gardeners" });
  });
});

test("each page saves its own answers and keeps the other's, and progress remembers both", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    const { contact, questions } = splitFields(fields);
    const [tier] = await tx<{ id: string }[]>`
      insert into public.ticket_tiers (edition_id, name, price_cents) values (${editionId}, 'Standard', 5000) returning id
    `;
    const tierId = Number(tier!.id);
    const { contribution, ...details } = values.answers;

    await saveRegistration(tx, userId, editionId, { ...values, answers: details, checked: [] }, contact);
    await saveTierChoice(tx, userId, editionId, tierId);
    expect(await getProgress(tx, userId, editionId)).toEqual({ tierId, questionsSaved: false });

    await saveRegistration(tx, userId, editionId, { ...values, answers: { contribution: contribution! } }, questions);
    await markQuestionsSaved(tx, userId, editionId);
    // Changing the contact details later keeps the questions saved.
    await saveRegistration(tx, userId, editionId, { ...values, answers: { ...details, city: "Ottawa" }, checked: [] }, contact);
    await saveTierChoice(tx, userId, editionId, tierId);
    expect(await getProgress(tx, userId, editionId)).toEqual({ tierId, questionsSaved: true });
    const input = await getRegistration(tx, userId, editionId, fields);
    expect(input.answers).toMatchObject({ city: "Ottawa", contribution: "Other gardeners" });

    // A removed tier leaves no choice behind.
    await tx`delete from public.ticket_tiers where id = ${tierId}`;
    expect(await getProgress(tx, userId, editionId)).toEqual({ tierId: null, questionsSaved: true });
  });
});

test("contact details come from the latest earlier edition, and nothing else does", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId, editionId } = await setUp(tx);
    const edition = async (year: number) => {
      const [row] = await tx<{ id: string }[]>`insert into public.editions (year) values (${year}) returning id`;
      return Number(row!.id);
    };
    // Years no other test file uses, since files run at once and an edition's year is unique.
    const older = await edition(2084);
    const newer = await edition(2085);
    const later = await edition(2101);
    await saveRegistration(tx, userId, older, values, fields);
    await saveRegistration(tx, userId, newer, { ...values, answers: { city: "Ottawa", country: "Canada" } }, fields);
    await saveRegistration(tx, userId, later, { ...values, answers: { city: "Paris", country: "France" } }, fields);

    expect(await getEarlierContact(tx, userId, editionId, fields)).toEqual({ address: "1 Main St", city: "Ottawa", country: "Canada" });
    // Filling in is only a suggestion: nothing is saved for this edition until they do.
    expect((await getRegistration(tx, userId, editionId, fields)).answers.city).toBe("");
    // Nobody else's details.
    const other = await tx<{ id: string }[]>`
      insert into auth.users (id, email, aud, role)
      values (gen_random_uuid(), ${`reg-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated') returning id
    `;
    expect(await getEarlierContact(tx, other[0]!.id, editionId, fields)).toEqual({});
  });
});

test("nobody can be returning until someone has registered for an earlier Limicon", async () => {
  await inRolledBackTransaction(async (tx) => {
    const { userId } = await setUp(tx);
    // Before any other test's edition, so nobody else's answers count.
    const edition = async (year: number) => Number((await tx<{ id: string }[]>`insert into public.editions (year) values (${year}) returning id`)[0]!.id);
    const [earlier, now] = [await edition(903), await edition(904)];
    await saveRegistration(tx, userId, now, values, fields);
    expect(await hasReturningMembers(tx, now)).toBe(false);
    await saveRegistration(tx, userId, earlier, values, fields);
    expect(await hasReturningMembers(tx, now)).toBe(true);
  });
});
