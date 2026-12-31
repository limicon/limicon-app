import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import { pngFile } from "../../test/media";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

/** A sale and an unfinished checkout for the current Limicon, both just now. */
async function sales(app: TestApp) {
  const { id } = await app.edition();
  const [ada, bo] = [await app.person({ first: "Ada", last: "Buyer" }), await app.person({ first: "Bo", last: "Browser" })];
  await app.db`insert into public.orders (edition_id, buyer_id, status, amount_cents, completed_at) values (${id}, ${ada.id}, 'paid', 4200, now())`;
  await app.ticket(ada, "paid");
  await app.db`insert into public.orders (edition_id, buyer_id, status, amount_cents) values (${id}, ${bo.id}, 'pending', 9900)`;
}

describe("the Overview", () => {
  test("shows revenue and buyers only to roles that see orders and money", () => inApp(async (app) => {
    await sales(app);
    const open = async (who: Person) => app.as(who).get("/admin");
    const clerk = await open(await app.helper(["orders"]));
    expect(clerk.data("routes/admin/overview").overview).toMatchObject({ totals: { paid: 1, revenueCents: 4200 }, recentBuyers: [{ name: "Ada Buyer" }], incomplete: [{ name: "Bo Browser" }] });

    const helper = await app.helper(["website"]);
    const editor = await open(helper);
    const { overview } = editor.data("routes/admin/overview");
    expect(overview).toMatchObject({ totals: { paid: 1, revenueCents: 0 }, thisWeek: { paid: 1, revenueCents: 0 }, recentBuyers: [], incomplete: [] });
    // Not in the data the page carries either. The viewer's own address is random, so it can hold "4200" by chance.
    const html = editor.html.replaceAll(helper.email, "");
    for (const secret of ["Ada Buyer", "Bo Browser", "4200", "9900"]) expect(html, secret).not.toContain(secret);
  }));

  test("the week's purchases are counted for everyone, buyers' names or not", () => inApp(async (app) => {
    await sales(app);
    expect((await app.as(await app.helper(["website"])).get("/admin")).text).toContain("The last 7 days · 1 purchase ");
  }));

  test("counts only this edition's tickets, and leaves refunds out", () => inApp(async (app) => {
    const admin = await app.admin();
    const before = await app.newEdition(2200 + Math.floor(Math.random() * 700));
    const [ada, bo, cy] = [await app.person(), await app.person(), await app.person()];
    await app.ticket(ada, "comp");
    await app.ticket(bo, "refunded");
    await app.db`insert into public.tickets (profile_id, edition_id, status) values (${cy.id}, ${before.id}, 'paid')`;
    expect((await app.as(admin).get("/admin")).data("routes/admin/overview").overview.totals).toMatchObject({ ticketHolders: 1, paid: 0, comp: 1 });
  }));
});

/** A report of a Community comment, waiting to be addressed. */
async function report(app: TestApp, subject: Person) {
  const [row] = await app.db<{ id: string }[]>`
    insert into public.community_reports (kind, body, written_at, subject_id, subject_name, reporter_name)
    values ('comment', 'Something unkind', now(), ${subject.id}, ${subject.name}, 'Rae Porter') returning id
  `;
  return row!.id;
}

/** An incident report, hidden from the admins given. */
async function incident(app: TestApp, description: string, hiddenFrom: Person[] = []) {
  const [row] = await app.db<{ id: string }[]>`
    insert into public.incident_reports
      (reporter_name, contact_by, occurred_on, occurred_zone, place, types, affected, affected_roles, others_roles, description, asked_to_stop, resolution_attempted, resolved, preferences, hidden_from)
    values ('Rae Porter', 'none', '2027-03-20', 'UTC', 'other', '{intimidation}', 'me', '{participant}', '{unsure}', ${description}, 'no', 'no', 'no', '{}', ${hiddenFrom.map((p) => p.id)}::uuid[])
    returning id
  `;
  return row!.id;
}

describe("the console's menu", () => {
  test("only admins are told how many reports are waiting", () => inApp(async (app) => {
    const subject = await app.member();
    const waiting = async (who: Person) => (await app.as(who).get("/admin")).data("routes/admin/layout").forms.reduce((all: Record<string, number>, form: { key: string; count: number }) => ({ ...all, [form.key]: form.count }), {});
    const [admin, helper] = [await app.admin(), await app.helper(["website", "settings", "inbox"])];
    await report(app, subject);
    await incident(app, "Shouting");
    const told = await waiting(admin);
    expect([told["reported-posts"] > 0, told.incident > 0]).toEqual([true, true]);
    const others = await waiting(helper);
    expect([others["reported-posts"], others.incident]).toEqual([undefined, undefined]);
    expect((await app.as(helper).get("/admin")).data("routes/admin/layout").toAddress).toMatchObject({ "/admin/forms": 0, "/admin/tasks#urgent": 0 });
  }));
});

describe("addressing reports", () => {
  test("a Code of Conduct report needs the box ticked and how, and only the first admin's record is kept", () => inApp(async (app) => {
    const [ada, bo, subject] = [await app.admin({ first: "Ada" }), await app.admin({ first: "Bo" }), await app.member()];
    const reportId = await report(app, subject);
    const address = async (who: Person, fields: Record<string, string | boolean>) => (await app.as(who).post("/admin/reports", { reportId, ...fields })).actionData;
    expect(await address(ada, { how: "Spoke to them" })).toMatchObject({ ok: false, reportId, problem: expect.stringContaining("Tick the box") });
    expect(await address(ada, { how: " ", addressed: true })).toMatchObject({ ok: false, reportId, problem: expect.stringContaining("Say how") });
    expect(await address(ada, { how: "Spoke to them", addressed: true })).toEqual({ ok: true });
    expect(await address(bo, { how: "Ignored it", addressed: true })).toMatchObject({ ok: false, problem: expect.stringContaining("already addressed") });
    const saved = (await app.as(bo).get("/admin/reports")).data("routes/admin/reports").reports.find((r: { id: string }) => r.id === reportId);
    expect(saved).toMatchObject({ howAddressed: "Spoke to them", addressedByName: expect.stringContaining("Ada") });
    expect((await app.as(ada).post("/admin/reports", { reportId: "1", how: "x", addressed: true })).status).toBe(404);
  }));

  test("an admin an incident report is hidden from can't see it, or close it by its id", () => inApp(async (app) => {
    const [ada, tagged] = [await app.admin({ first: "Ada" }), await app.admin({ first: "Bo" })];
    const description = `They shouted ${crypto.randomUUID()}`;
    const incidentId = await incident(app, description, [tagged]);
    expect((await app.as(ada).get("/admin/incidents")).text).toContain(description);
    expect((await app.as(tagged).get("/admin/incidents")).html).not.toContain(description);

    const close = (who: Person) => app.as(who).post("/admin/incidents", { incidentId, how: "Nothing happened", addressed: true });
    expect((await close(tagged)).actionData.ok).toBe(false);
    expect(await app.db`select addressed_at from public.incident_reports where id = ${incidentId}`).toEqual([{ addressed_at: null }]);
    expect((await close(ada)).actionData).toEqual({ ok: true });
  }));
});

describe("sessions in the console", () => {
  test("lists this edition's sessions, all of them or only drafts or published ones", () => inApp(async (app) => {
    const [admin, host] = [await app.admin(), await app.member()];
    const before = await app.newEdition(2200 + Math.floor(Math.random() * 700));
    await app.session({ host, title: "Open" });
    await app.session({ host, title: "Draft", published: false });
    await app.session({ host, title: "Long ago", editionId: before.id });
    const listed = async (show: string) => {
      const { sessions, counts } = (await app.as(admin).get(`/admin/sessions?show=${show}`)).data("routes/admin/sessions");
      return { titles: sessions.map((s: { title: string }) => s.title).sort(), counts };
    };
    const counts = { all: 2, published: 1, drafts: 1 };
    expect(await listed("published")).toEqual({ titles: ["Open"], counts });
    expect(await listed("drafts")).toEqual({ titles: ["Draft"], counts });
    expect(await listed("made-up")).toEqual({ titles: ["Draft", "Open"], counts });
  }));

  test("taking one off the calendar cancels its RSVPs and leaves its host a draft", () => inApp(async (app) => {
    const [admin, host, guest] = [await app.admin(), await app.member(), await app.member()];
    const sessionId = await app.session({ host });
    await app.rsvp(guest, sessionId);
    expect((await app.as(admin).post("/admin/sessions?show=published", { intent: "unpublish", sessionId })).location).toBe("/admin/sessions?show=published&done=unpublished");
    expect(await app.db`select published from public.sessions where id = ${sessionId}`).toEqual([{ published: false }]);
    expect(await app.db`select 1 from public.session_rsvps where session_id = ${sessionId}`).toEqual([]);
    expect((await app.as(host).get(`/members/host/${sessionId}`)).status).toBe(200);
  }));

  test("another edition's session can't be opened, changed or taken off from here", () => inApp(async (app) => {
    const [admin, host] = [await app.admin(), await app.member()];
    const before = await app.newEdition(2200 + Math.floor(Math.random() * 700));
    const sessionId = await app.session({ host, editionId: before.id });
    expect((await app.as(admin).get(`/admin/sessions/${sessionId}`)).status).toBe(404);
    expect((await app.as(admin).post(`/admin/sessions/${sessionId}`, { intent: "delete" })).status).toBe(404);
    await app.as(admin).post("/admin/sessions", { intent: "unpublish", sessionId });
    expect(await app.db`select published from public.sessions where id = ${sessionId}`).toEqual([{ published: true }]);
  }));

  test("an admin edits and deletes a session they don't host, and it stays its host's", () => inApp(async (app) => {
    const [admin, host] = [await app.admin(), await app.member()];
    const sessionId = await app.session({ host, title: "Soil", published: false });
    const saved = await app.as(admin).post(`/admin/sessions/${sessionId}`, { intent: "draft", title: "Soil and seeds", timeZone: "UTC" });
    expect(saved.location).toMatch(new RegExp(`^/admin/sessions/${sessionId}\\?saved=draft`));
    expect(await app.db`select s.title, h.profile_id from public.sessions s join public.session_hosts h on h.session_id = s.id where s.id = ${sessionId}`).toEqual([{ title: "Soil and seeds", profile_id: host.id }]);
    expect((await app.as(admin).post(`/admin/sessions/${sessionId}`, { intent: "delete" })).location).toBe("/admin/sessions?deleted=1");
    expect(await app.db`select 1 from public.sessions where id = ${sessionId}`).toEqual([]);
  }));

  test("a session that doesn't exist, and an unknown intent, are refused", () => inApp(async (app) => {
    const admin = await app.admin();
    const post = async (fields: Record<string, string>) => (await app.as(admin).post("/admin/sessions", fields)).status;
    expect(await post({ intent: "unpublish", sessionId: "1" })).toBe(404);
    expect(await post({ intent: "publish", sessionId: crypto.randomUUID() })).toBe(400);
  }));
});

describe("uploading a file", () => {
  const send = (app: TestApp, who: Person, file: File, fields: Record<string, string> = {}) => app.as(who).post("/admin/upload", { file, ...fields });

  test("is for roles that edit the website, settings or updates", () => inApp(async (app) => {
    for (const privilege of ["website", "settings", "updates"] as const) {
      const { url } = (await send(app, await app.helper([privilege]), pngFile())).actionData;
      expect(app.media.files.has(url.replace("/media/", "")), privilege).toBe(true);
    }
    const stored = app.media.files.size;
    for (const privilege of ["orders", "inbox", "email"] as const) expect((await send(app, await app.helper([privilege]), pngFile())).status, privilege).toBe(403);
    expect(app.media.files.size).toBe(stored);
  }));

  test("takes no pages, scripts or oversized files, and only pictures where a picture goes", () => inApp(async (app) => {
    const editor = await app.helper(["website"]);
    const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);
    for (const name of ["page.html", "drawing.svg", "script.js", "noextension", "picture.png.exe"]) expect((await send(app, editor, file(name))).status, name).toBe(400);
    expect((await send(app, editor, file("empty.png", 0))).actionData).toEqual({ error: "Choose a file." });
    expect((await send(app, editor, file("big.pdf", 10 * 1024 * 1024 + 1))).actionData).toEqual({ error: "Files can be up to 10 MB." });
    expect((await send(app, editor, file("notes.pdf"), { images: "1" })).status).toBe(400);
    expect(app.media.files.size).toBe(0);
    expect((await send(app, editor, file("notes.pdf"))).actionData).toMatchObject({ name: "notes.pdf", image: false });
  }));
});
