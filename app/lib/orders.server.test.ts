import type { TransactionSql } from "postgres";
import { describe, expect, test } from "vitest";

import { issueCompTickets, listCompInvitations } from "./admin.server";
import { readUserFilters } from "./admin-users";
import { listUsers } from "./admin-users.server";
import type { Db } from "./db.server";
import { getEventDetails, saveEventDetails } from "./event.server";
import { countGuests, getOrderSummary } from "./orders.server";
import { addSiteDocument, getSiteDocument, lastUpdatedLabel, listPolicyLinks, saveSiteDocument } from "./site-documents.server";
import { getPage, listMenuPages, movePage, savePage } from "./site-pages.server";
import { connectTestDb } from "./test-db";

// Runs against the local Supabase database from `npm run db:start`.
const { inRolledBackTransaction } = connectTestDb();

async function person(tx: Db, first: string, last: string) {
  const [user] = await tx<{ id: string }[]>`
    insert into auth.users (id, email, aud, role, email_confirmed_at, raw_user_meta_data)
    values (gen_random_uuid(), ${`${first.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}@example.org`}, 'authenticated', 'authenticated', now(),
            ${tx.json({ given_name: first, family_name: last })})
    returning id
  `;
  return user!.id;
}

async function edition(tx: Db) {
  const [row] = await tx<{ id: string }[]>`insert into public.editions (year) values (2105) returning id`;
  return Number(row!.id);
}

async function order(tx: Db, editionId: number, buyer: string, status: string, cents: number, at: string) {
  const [row] = await tx<{ id: string }[]>`
    insert into public.orders (edition_id, buyer_id, status, amount_cents, created_at)
    values (${editionId}, ${buyer}, ${status}, ${cents}, ${at})
    returning id
  `;
  if (status === "paid" || status === "comp") {
    await tx`
      insert into public.tickets (profile_id, edition_id, status, amount_paid_cents, order_id)
      values (${buyer}, ${editionId}, ${status}, ${cents}, ${row!.id})
    `;
  }
}

describe("orders on the Users page", () => {
  test("sum up, sort by any column, and filter to incomplete ones", async () => {
    await inRolledBackTransaction(async (tx) => {
      const id = await edition(tx);
      // All of it: the search covers emails too, and a short piece can match one left by the e2e tests.
      const tag = crypto.randomUUID();
      const ada = await person(tx, "Ada", `Lovelace${tag}`);
      const bo = await person(tx, "Bo", `Zhang${tag}`);
      const cy = await person(tx, "Cy", `Adams${tag}`);
      await order(tx, id, ada, "paid", 15000, "2027-01-03");
      await order(tx, id, bo, "pending", 5000, "2027-01-05");
      await order(tx, id, cy, "comp", 0, "2027-01-04");

      expect(await getOrderSummary(tx, id)).toEqual({ orders: 2, ticketsPurchased: 1, revenueCents: 15000, incomplete: 1 });

      const names = async (query: Record<string, string>) =>
        (await listUsers(tx, id, readUserFilters(new URLSearchParams({ q: tag, ...query })))).users.map((u) => u.firstName);
      expect(await names({ sort: "ordered" })).toEqual(["Bo", "Cy", "Ada"]);
      expect(await names({ sort: "first", dir: "asc" })).toEqual(["Ada", "Bo", "Cy"]);
      expect(await names({ sort: "first", dir: "desc" })).toEqual(["Cy", "Bo", "Ada"]);
      expect(await names({ sort: "last" })).toEqual(["Cy", "Ada", "Bo"]);
      expect(await names({ sort: "price" })).toEqual(["Ada", "Bo", "Cy"]);
      expect(await names({ ticket: "pending" })).toEqual(["Bo"]);
      expect(await names({ ticket: "holder", sort: "first" })).toEqual(["Ada", "Cy"]);
      expect(await names({ ticket: "none", sort: "first" })).toEqual(["Bo"]);
    });
  });

  test("allow one paid or comped order per person, but any number of unfinished checkouts", async () => {
    await inRolledBackTransaction(async (tx) => {
      const id = await edition(tx);
      const ada = await person(tx, "Ada", "Lovelace");
      await tx`insert into public.orders (edition_id, buyer_id, status) values (${id}, ${ada}, 'pending')`;
      await tx`insert into public.orders (edition_id, buyer_id, status) values (${id}, ${ada}, 'pending')`;
      await tx`insert into public.orders (edition_id, buyer_id, status) values (${id}, ${ada}, 'refunded')`;
      await tx`insert into public.orders (edition_id, buyer_id, status) values (${id}, ${ada}, 'paid')`;
      await expect(
        // A savepoint keeps the expected failure from aborting the test's transaction.
        (tx as unknown as TransactionSql).savepoint((sp) => sp`insert into public.orders (edition_id, buyer_id, status) values (${id}, ${ada}, 'comp')`),
      ).rejects.toThrow(/orders_one_per_person_per_edition/);
    });
  });
});

describe("active members and alumni", () => {
  test("members hold a ticket this year, alumni held one before and not now, with their address", async () => {
    await inRolledBackTransaction(async (tx) => {
      const [past] = await tx<{ id: string }[]>`insert into public.editions (year) values (2094) returning id`;
      const id = await edition(tx);
      const tag = crypto.randomUUID().slice(0, 6);
      const ada = await person(tx, "Ada", tag);
      const cy = await person(tx, "Cy", tag);
      await person(tx, "Bo", tag);
      await order(tx, Number(past!.id), cy, "paid", 5000, "2026-01-03");
      await order(tx, Number(past!.id), ada, "paid", 5000, "2026-01-03");
      await order(tx, id, ada, "paid", 5000, "2027-01-03");
      await tx`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${ada}, ${id}, 'address', '1 Main St')`;

      expect(await countGuests(tx, id)).toBe(1);
      const rows = async (ticket: string) =>
        (await listUsers(tx, id, readUserFilters(new URLSearchParams({ q: tag, ticket, sort: "first" })))).users;
      expect((await rows("holder")).map((u) => u.firstName)).toEqual(["Ada"]);
      expect((await rows("holder"))[0]).toMatchObject({ address: "1 Main St", alumni: false, ticketStatus: "paid" });
      expect((await rows("alumni")).map((u) => u.firstName)).toEqual(["Cy"]);
      expect((await rows("none")).map((u) => u.firstName)).toEqual(["Bo", "Cy"]);
    });
  });
});

describe("comp tickets", () => {
  test("go to accounts now, and to new addresses at their first sign-in", async () => {
    await inRolledBackTransaction(async (tx) => {
      const id = await edition(tx);
      const by = await person(tx, "Ada", "Lovelace");
      const [row] = await tx<{ email: string }[]>`select email from auth.users where id = ${by}`;
      const adaEmail = row!.email;
      const fresh = `new-${crypto.randomUUID().slice(0, 6)}@example.org`;
      const results = await issueCompTickets(tx, { editionId: id, emails: [adaEmail, fresh], tierId: null, invitedBy: by });
      expect(results).toEqual([
        { email: adaEmail, outcome: "issued" },
        { email: fresh, outcome: "invited" },
      ]);
      expect(await issueCompTickets(tx, { editionId: id, emails: [adaEmail, fresh], tierId: null, invitedBy: by })).toEqual([
        { email: adaEmail, outcome: "has-ticket" },
        { email: fresh, outcome: "already-invited" },
      ]);
      expect((await listCompInvitations(tx, id)).map((i) => i.email)).toEqual([fresh]);

      // Their first sign-in makes the account, which takes the ticket.
      const [user] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, aud, role, email_confirmed_at) values (gen_random_uuid(), ${fresh}, 'authenticated', 'authenticated', now()) returning id
      `;
      const tickets = await tx`select status from public.tickets where profile_id = ${user!.id} and edition_id = ${id}`;
      expect([...tickets]).toEqual([{ status: "comp" }]);
      expect(await listCompInvitations(tx, id)).toEqual([]);
    });
  });
});

test("the event's details save, with calendar days that follow the start and end", async () => {
  await inRolledBackTransaction(async (tx) => {
    const id = await edition(tx);
    const about = { type: "doc" as const, content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "Hello" }] }] };
    const replaced = await saveEventDetails(tx, id, {
      name: "Limicon 2099",
      teaser: "Open space",
      // 2099-03-07 03:00 UTC is still 6 March in Toronto.
      startsAt: new Date("2099-03-07T03:00:00Z"),
      endsAt: new Date("2099-04-03T20:00:00Z"),
      startTimeZone: "America/Toronto",
      endTimeZone: "Europe/London",
      imageKey: "3f2a9c1e-1111-4222-8333-444455556666.png",
      about,
    });
    expect(replaced).toBeNull();
    expect(await getEventDetails(tx, id)).toMatchObject({ name: "Limicon 2099", teaser: "Open space", about });
    const [days] = await tx`select to_char(starts_on, 'YYYY-MM-DD') as first, to_char(ends_on, 'YYYY-MM-DD') as last from public.editions where id = ${id}`;
    expect(days).toEqual({ first: "2099-03-06", last: "2099-04-03" });

    const again = await saveEventDetails(tx, id, { ...(await getEventDetails(tx, id)), imageKey: null });
    expect(again).toBe("3f2a9c1e-1111-4222-8333-444455556666.png");
  });
});

test("an edited policy replaces the built-in text", async () => {
  await inRolledBackTransaction(async (tx) => {
    const by = await person(tx, "Ada", "Lovelace");
    await tx`update public.site_documents set body = null where slug = 'privacy'`;
    expect((await getSiteDocument(tx, "privacy"))?.body).toBeNull();
    const body = { type: "doc" as const, content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "New policy" }] }] };
    await saveSiteDocument(tx, "privacy", body, by);
    expect(await getSiteDocument(tx, "privacy")).toMatchObject({ title: "Privacy Policy", body, updatedBy: "Ada Lovelace" });

    // A "Last updated" line typed into the text goes: the page shows the date it was saved.
    const dated = { type: "doc" as const, content: [...body.content, { type: "paragraph" as const, content: [{ type: "text" as const, text: "Last updated 5 February 2026" }] }] };
    await saveSiteDocument(tx, "privacy", dated, by);
    expect((await getSiteDocument(tx, "privacy"))?.body).toEqual(body);
    expect(lastUpdatedLabel(new Date("2026-11-28T03:00:00Z"))).toBe("Last updated 27 November 2026");
  });
});

test("an added policy follows the built-in ones, and a repeated title gets its own address", async () => {
  await inRolledBackTransaction(async (tx) => {
    const by = await person(tx, "Ada", "Lovelace");
    await tx`delete from public.site_documents where slug not in ('privacy', 'conduct')`;
    const body = { type: "doc" as const, content: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "Ask us first" }] }] };
    expect(await addSiteDocument(tx, "Refund Policy", body, by)).toBe("refund-policy");
    expect(await addSiteDocument(tx, "Refund Policy", body, by)).toBe("refund-policy-2");
    // A title that would take a built-in policy's address leaves that policy alone.
    expect(await addSiteDocument(tx, "Privacy", body, by)).toBe("privacy-2");
    expect(await getSiteDocument(tx, "refund-policy")).toMatchObject({ title: "Refund Policy", body, updatedBy: "Ada Lovelace" });
    expect((await listPolicyLinks(tx)).map((p) => p.slug)).toEqual(["privacy", "conduct", "privacy-2", "refund-policy", "refund-policy-2"]);
  });
});

test("pages save, refuse a taken address, and fill the menu in order when published", async () => {
  await inRolledBackTransaction(async (tx) => {
    const by = await person(tx, "Ada", "Lovelace");
    await tx`delete from public.site_pages where slug <> 'home'`;
    const meta = (slug: string, published = true) => ({ title: slug, slug, menuLabel: "", inMenu: true, published });
    expect(await savePage(tx, null, meta("history"), [], by)).toBe("saved");
    expect(await savePage(tx, null, meta("contact"), [], by)).toBe("saved");
    expect(await savePage(tx, null, meta("drafty", false), [], by)).toBe("saved");
    expect(await savePage(tx, null, meta("history"), [], by)).toBe("taken");

    expect((await listMenuPages(tx)).map((p) => p.slug)).toEqual(["history", "contact"]);
    await movePage(tx, "contact", -1);
    expect((await listMenuPages(tx)).map((p) => p.slug)).toEqual(["contact", "history"]);

    // Renaming keeps the page, under its new address.
    expect(await savePage(tx, "history", { ...meta("our-history"), menuLabel: "History" }, [{ id: "e", type: "event", background: { kind: "plain" }, effect: "none" }], by)).toBe("saved");
    expect(await getPage(tx, "history")).toBeNull();
    expect(await getPage(tx, "our-history")).toMatchObject({ menuLabel: "History", sections: [{ type: "event" }], updatedBy: "Ada Lovelace" });
    expect((await listMenuPages(tx)).map((p) => p.label)).toEqual(["contact", "History"]);
  });
});
