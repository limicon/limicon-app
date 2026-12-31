import { describe, expect, test } from "vitest";

import type { Db } from "./db.server";
import { getMembership } from "./membership.server";
import { connectTestDb } from "./test-db";
import { finishCompQuestions } from "./welcome.server";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

/** Runs `work` in a transaction that is always rolled back, so tests leave no rows behind. */
async function newAccount(tx: Db) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role)
    values (gen_random_uuid(), ${`member-${crypto.randomUUID()}@example.org`}, 'authenticated', 'authenticated')
    returning id
  `;
  return user!.id;
}

async function currentEditionId(tx: Db) {
  const [edition] = await tx<{ id: number }[]>`select id from public.editions order by year desc limit 1`;
  return edition!.id;
}

describe("getMembership", () => {
  test("a visitor is signed out, and learns the current edition's year", async () => {
    await inRolledBackTransaction(async (tx) => {
      await tx`insert into public.editions (year, starts_on, ends_on) values (2098, '2098-03-08', '2098-04-04')`;
      expect(await getMembership(tx, null)).toEqual({
        status: "signed-out",
        isAdmin: false,
        canHost: false,
        ended: false,
        mustRegister: false,
        selfDeactivated: false,
        edition: { id: expect.any(Number), year: 2098, firstDay: "2098-03-08", lastDay: "2098-04-04" },
      });
    });
  });

  test("a new account needs a ticket", async () => {
    await inRolledBackTransaction(async (tx) => {
      const userId = await newAccount(tx);
      expect((await getMembership(tx, userId)).status).toBe("needs-ticket");
    });
  });

  test("a paid or comp ticket for the current edition opens the Members area", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await currentEditionId(tx);
      for (const status of ["paid", "comp"]) {
        const userId = await newAccount(tx);
        await tx`insert into public.tickets (profile_id, edition_id, status) values (${userId}, ${editionId}, ${status})`;
        expect((await getMembership(tx, userId)).status).toBe("member");
      }
    });
  });

  test("a refunded ticket, or one for an earlier edition, doesn't", async () => {
    await inRolledBackTransaction(async (tx) => {
      const refunded = await newAccount(tx);
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${refunded}, ${await currentEditionId(tx)}, 'refunded')`;

      const alumnus = await newAccount(tx);
      const [past] = await tx<{ id: number }[]>`insert into public.editions (year) values (1999) returning id`;
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${alumnus}, ${past!.id}, 'paid')`;

      expect((await getMembership(tx, refunded)).status).toBe("needs-ticket");
      expect((await getMembership(tx, alumnus)).status).toBe("needs-ticket");
    });
  });

  test("an admin is a member without a ticket", async () => {
    await inRolledBackTransaction(async (tx) => {
      const userId = await newAccount(tx);
      await tx`insert into public.admin_permissions (profile_id, permission) values (${userId}, 'full')`;
      expect(await getMembership(tx, userId)).toMatchObject({ status: "member", isAdmin: true });
    });
  });

  test("members can host once the Host a Session form is on; admins always can", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await currentEditionId(tx);
      const member = await newAccount(tx);
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${member}, ${editionId}, 'paid')`;
      const admin = await newAccount(tx);
      await tx`insert into public.admin_permissions (profile_id, permission) values (${admin}, 'full')`;

      await tx`update public.editions set host_form_open = false where id = ${editionId}`;
      expect((await getMembership(tx, member)).canHost).toBe(false);
      expect((await getMembership(tx, admin)).canHost).toBe(true);

      await tx`update public.editions set host_form_open = true where id = ${editionId}`;
      expect((await getMembership(tx, member)).canHost).toBe(true);
    });
  });

  test("once Limicon has ended, members can't host even with the form on; admins still can", async () => {
    await inRolledBackTransaction(async (tx) => {
      const editionId = await currentEditionId(tx);
      const member = await newAccount(tx);
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${member}, ${editionId}, 'paid')`;
      const admin = await newAccount(tx);
      await tx`insert into public.admin_permissions (profile_id, permission) values (${admin}, 'full')`;
      await tx`update public.editions set host_form_open = true where id = ${editionId}`;

      await tx`update public.editions set starts_at = now() + interval '1 day', ends_at = now() + interval '2 days' where id = ${editionId}`;
      expect(await getMembership(tx, member)).toMatchObject({ ended: false, canHost: true });

      await tx`update public.editions set starts_at = now() - interval '2 days', ends_at = now() - interval '1 minute' where id = ${editionId}`;
      expect(await getMembership(tx, member)).toMatchObject({ ended: true, canHost: false, status: "member" });
      expect(await getMembership(tx, admin)).toMatchObject({ ended: true, canHost: true });
    });
  });
});

test("only a comp ticket's holder must finish registering, until they've finished its steps", async () => {
  await inRolledBackTransaction(async (tx) => {
    const editionId = await currentEditionId(tx);
    const holder = async (status: string) => {
      const userId = await newAccount(tx);
      await tx`insert into public.tickets (profile_id, edition_id, status) values (${userId}, ${editionId}, ${status})`;
      return userId;
    };
    expect((await getMembership(tx, await newAccount(tx))).mustRegister).toBe(false);
    expect((await getMembership(tx, await holder("paid"))).mustRegister).toBe(false);

    const comp = await holder("comp");
    expect(await getMembership(tx, comp)).toMatchObject({ status: "member", mustRegister: true });
    // Admins too.
    await tx`insert into public.admin_permissions (profile_id, permission) values (${comp}, 'full')`;
    expect((await getMembership(tx, comp)).mustRegister).toBe(true);
    // Partway through still counts.
    await tx`insert into public.registrations (profile_id, edition_id, questions_saved_at) values (${comp}, ${editionId}, now())`;
    expect((await getMembership(tx, comp)).mustRegister).toBe(true);
    await finishCompQuestions(tx, comp, editionId);
    expect(await getMembership(tx, comp)).toMatchObject({ status: "member", mustRegister: false });
  });
});
