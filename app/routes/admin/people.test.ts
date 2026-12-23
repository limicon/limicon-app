import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

/** The rows of a CSV as the test's own people's, by a word their names or addresses share. */
const csvRows = (csv: string, word: string) => csv.split("\r\n").filter((line) => line.includes(word));
const newWord = () => `w${crypto.randomUUID().slice(0, 8)}`;

describe("the Users page", () => {
  test("search and filters narrow the list, and a page past the end still counts everyone", () => inApp(async (app) => {
    const word = newWord();
    const admin = await app.admin();
    const paid = await app.person({ first: "Ada", last: word });
    await app.ticket(paid);
    const comp = await app.person({ first: "Bo", last: word });
    await app.ticket(comp, "comp");
    const refunded = await app.person({ first: "Cy", last: word });
    await app.ticket(refunded, "refunded");
    const none = await app.person({ first: "Di", last: word });
    await app.db`update public.profiles set deactivated_at = now() where id = ${none.id}`;
    const host = await app.person({ first: "Ed", last: word });
    await app.session({ host });

    const listed = async (query: string) => {
      const { users, total } = (await app.as(admin).get(`/admin/users?q=${word}&sort=first&${query}`)).data("routes/admin/users");
      return [users.map((u: { firstName: string }) => u.firstName).join(" "), total];
    };
    // Deactivated accounts are left out until asked for.
    expect(await listed("")).toEqual(["Ada Bo Cy Ed", 4]);
    expect(await listed("account=all&dir=desc")).toEqual(["Ed Di Cy Bo Ada", 5]);
    expect(await listed("ticket=holder")).toEqual(["Ada Bo", 2]);
    expect(await listed("ticket=none")).toEqual(["Cy Ed", 2]);
    expect(await listed("ticket=refunded")).toEqual(["Cy", 1]);
    expect(await listed("account=deactivated")).toEqual(["Di", 1]);
    expect(await listed("role=host")).toEqual(["Ed", 1]);
    expect(await listed("page=9")).toEqual(["", 4]);
  }));

  test("ticket columns show only with Include ticket info, which sorting keeps", () => inApp(async (app) => {
    const admin = await app.admin();
    const table = async (query: string) => {
      const { html } = await app.as(admin).get(`/admin/users${query}`);
      const headings = [...html.matchAll(/<th [^>]*>(.*?)<\/th>/gs)].map((m) => m[1]!.replace(/<[^>]+>|[▲▼↕]/g, "").trim());
      return { headings, sortByEmail: /href="(\?[^"]*sort=email[^"]*)"/.exec(html)?.[1] ?? "" };
    };
    const people = ["Name", "Role", "Email", "Date joined", "Last signed in"];
    const plain = await table("");
    expect(plain.headings).toEqual(people);
    expect(plain.sortByEmail).not.toContain("tickets");
    const full = await table("?tickets=1");
    expect(full.headings).toEqual([...people, "Ticket", "Price", "Order date"]);
    expect(full.sortByEmail).toContain("tickets=1");
  }));

  test("a percent sign or underscore in a search is only that character", () => inApp(async (app) => {
    const word = newWord();
    const admin = await app.admin();
    await app.person({ first: "Ada", last: `${word}_x` });
    await app.person({ first: "Bo", last: `${word}yx` });
    const { users } = (await app.as(admin).get(`/admin/users?q=${word}_x`)).data("routes/admin/users");
    expect(users.map((u: { firstName: string }) => u.firstName)).toEqual(["Ada"]);
    expect((await app.as(admin).get(`/admin/users?q=${word}%25`)).data("routes/admin/users").users).toEqual([]);
  }));

  test("old links to Orders and Guests keep their search and filters", () => inApp(async (app) => {
    const admin = await app.admin();
    const goesTo = async (path: string) => (await app.as(admin).get(path)).location;
    expect(await goesTo("/admin/orders?status=pending&q=ada&tier=3")).toBe("/admin/users?ticket=pending&q=ada&tier=3");
    expect(await goesTo("/admin/orders?status=all")).toBe("/admin/users");
    expect(await goesTo("/admin/guests?sort=last&q=ada")).toBe("/admin/users?ticket=holder&sort=last&q=ada");
    expect(await goesTo("/admin/guests")).toBe("/admin/users?ticket=holder&sort=first");
  }));
});

describe("the Users download", () => {
  test("what a member typed can't run as a formula in the spreadsheet", () => inApp(async (app) => {
    const word = newWord();
    const clerk = await app.helper(["orders"]);
    const bo = await app.person({ first: `=HYPERLINK("https://evil.example","${word}")`, last: "+1" });
    const { id } = await app.edition();
    await app.db`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${bo.id}, ${id}, 'address', '@SUM(A1), Elm St')`;
    const csv = await app.as(clerk).get("/admin/users.csv?col=firstName&col=lastName&col=address");
    expect(csv.html.split("\r\n")[0]).toBe("First name,Last name,Address");
    expect(csvRows(csv.html, word)).toEqual([`"'=HYPERLINK(""https://evil.example"",""${word}"")",'+1,"'@SUM(A1), Elm St"`]);
    expect(csv.headers.get("Cache-Control")).toBe("no-store");
  }));

  test("holds everyone, or only whom the page's filters show, with each ticket's price", () => inApp(async (app) => {
    const word = newWord();
    const admin = await app.admin();
    const { id } = await app.edition();
    const [tier] = await app.db<{ id: string }[]>`insert into public.ticket_tiers (edition_id, name, price_cents) values (${id}, 'Supporter', 2550) returning id`;
    const ada = await app.person({ first: "Ada", last: word });
    await app.db`insert into public.orders (edition_id, buyer_id, tier_id, status, amount_cents, completed_at) values (${id}, ${ada.id}, ${tier!.id}, 'paid', 2550, now())`;
    await app.db`insert into public.tickets (profile_id, edition_id, tier_id, status, amount_paid_cents) values (${ada.id}, ${id}, ${tier!.id}, 'paid', 2550)`;
    const bo = await app.person({ first: "Bo", last: word });
    await app.ticket(bo, "comp");
    await app.person({ first: "Cy", last: word });

    const columns = "col=price&col=firstName&col=lastName&col=status&col=ticket&sort=first";
    const download = async (query: string) => csvRows((await app.as(admin).get(`/admin/users.csv?${columns}${query}`)).html, word);
    const [adaRow, boRow, cyRow] = [`Ada,${word},Paid,Supporter,25.50`, `Bo,${word},Comped,,Comped`, `Cy,${word},None,,`];
    expect(await download(`&q=${word}&ticket=paid`)).toEqual([adaRow, boRow, cyRow]);
    expect(await download(`&q=${word}&ticket=paid&filtered=1`)).toEqual([adaRow]);
  }));
});

describe("one person's page", () => {
  const act = (app: TestApp, admin: Person, who: Person, fields: Record<string, string>) => app.as(admin).post(`/admin/users/${who.id}`, fields);

  test("their name can be corrected or cleared, but not made too long", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.person({ first: "Bo", last: "Smiht" })];
    const name = async () => (await app.db`select first_name, last_name from public.profiles where id = ${bo.id}`)[0];
    expect((await act(app, admin, bo, { intent: "name", firstName: " Bo ", lastName: "Smith" })).location).toBe(`/admin/users/${bo.id}?done=name`);
    expect(await name()).toEqual({ first_name: "Bo", last_name: "Smith" });
    expect((await act(app, admin, bo, { intent: "name", firstName: "B".repeat(500), lastName: "" })).status).toBe(400);
    expect(await name()).toEqual({ first_name: "Bo", last_name: "Smith" });
    await act(app, admin, bo, { intent: "name", firstName: "Bo", lastName: " " });
    expect(await name()).toEqual({ first_name: "Bo", last_name: null });
  }));

  test("an admin's note shows to every admin, and only its author deletes it", () => inApp(async (app) => {
    const [ada, bo, member] = [await app.admin({ first: "Ada" }), await app.admin({ first: "Bo" }), await app.person()];
    const empty = await act(app, ada, member, { intent: "add-note", body: "  " });
    expect([empty.status, empty.actionData.error]).toEqual([400, "Write a note first."]);
    expect((await act(app, ada, member, { intent: "add-note", body: "x".repeat(20_000) })).status).toBe(400);

    await act(app, ada, member, { intent: "add-note", body: "Needs step-free access" });
    const [note] = (await app.as(bo).get(`/admin/users/${member.id}`)).data("routes/admin/user").user.notes;
    expect(note).toMatchObject({ body: "Needs step-free access", author: expect.stringContaining("Ada") });
    await act(app, bo, member, { intent: "delete-note", noteId: String(note.id) });
    expect((await app.as(bo).get(`/admin/users/${member.id}`)).data("routes/admin/user").user.notes).toHaveLength(1);
    await act(app, ada, member, { intent: "delete-note", noteId: String(note.id) });
    expect((await app.as(bo).get(`/admin/users/${member.id}`)).data("routes/admin/user").user.notes).toEqual([]);
  }));

  test("deactivating closes the Members area to them, and reactivating opens it", () => inApp(async (app) => {
    const [admin, bo] = [await app.admin(), await app.member()];
    const opens = async () => (await app.as(bo).get("/members/profile")).status === 200;
    expect(await opens()).toBe(true);
    await act(app, admin, bo, { intent: "deactivate" });
    expect(await opens()).toBe(false);
    const again = await act(app, admin, bo, { intent: "deactivate" });
    expect([again.status, again.actionData.error]).toEqual([409, "This account is already deactivated."]);
    await act(app, admin, bo, { intent: "reactivate" });
    expect(await opens()).toBe(true);
  }));

  test("an admin can't deactivate themselves here, or another admin", () => inApp(async (app) => {
    const [ada, bo] = [await app.admin(), await app.admin()];
    expect((await act(app, ada, ada, { intent: "deactivate" })).status).toBe(409);
    expect((await act(app, ada, bo, { intent: "deactivate" })).status).toBe(403);
    expect(await app.db`select 1 from public.profiles where id in (${ada.id}, ${bo.id}) and deactivated_at is not null`).toEqual([]);
  }));

  test("a comp ticket can be taken back with its order, but a paid one can't", () => inApp(async (app) => {
    const [admin, bo, cy] = [await app.admin(), await app.person(), await app.person()];
    await app.as(admin).post("/admin/limicon/discounts", { intent: "comp", emails: bo.email });
    await app.ticket(cy, "paid");
    const ticketsOf = (who: Person) => app.db<{ id: string }[]>`select id from public.tickets where profile_id = ${who.id}`;
    for (const who of [bo, cy]) await act(app, admin, who, { intent: "remove-comp", ticketId: (await ticketsOf(who))[0]!.id });
    expect([(await ticketsOf(bo)).length, (await ticketsOf(cy)).length]).toEqual([0, 1]);
    expect(await app.db`select 1 from public.orders where buyer_id = ${bo.id}`).toEqual([]);
  }));

  test("nobody's page, and an unknown intent, are refused", () => inApp(async (app) => {
    const admin = await app.admin();
    for (const id of ["1", crypto.randomUUID()]) expect((await app.as(admin).get(`/admin/users/${id}`)).status, id).toBe(404);
    expect((await act(app, admin, admin, { intent: "delete-account" })).status).toBe(400);
  }));
});

describe("starting emails again to someone who unsubscribed", () => {
  test("needs a real address, the person's permission and Postmark, and changes nothing without them", () => inApp(async (app) => {
    const sender = await app.helper(["email"]);
    const email = `left-${crypto.randomUUID()}@example.org`;
    await app.db`insert into public.email_unsubscribes (email, stream, reason) values (${email}, 'newsletters', 'unsubscribe')`;
    const ask = async (fields: Record<string, string>) => (await app.as(sender).post("/admin/users/resubscribe", fields)).status;
    expect(await ask({ email: "nobody", permission: "yes" })).toBe(400);
    expect(await ask({ email })).toBe(400);
    expect(await ask({ email, permission: "yes" })).toBe(503);
    expect(await app.db`select 1 from public.email_unsubscribes where email = ${email}`).toHaveLength(1);
  }));
});
