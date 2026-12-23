import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";

const { inApp } = connectTestApp();

/** Posts to the Limicon page as someone who may only edit its settings. */
async function settingsDesk(app: TestApp) {
  const clerk = await app.helper(["settings"]);
  const { id: editionId } = await app.edition();
  return {
    editionId,
    post: (intent: string, fields: Record<string, string | boolean | string[]> = {}) => app.as(clerk).post("/admin/limicon", { intent, ...fields }),
    page: async () => (await app.as(clerk).get("/admin/limicon")).data("routes/admin/limicon"),
  };
}

/** A Limicon before the test's own, so its own stays the current one. */
const earlierEdition = (app: TestApp) => app.newEdition(2200 + Math.floor(Math.random() * 700));

describe("comp tickets", () => {
  test("go to accounts now and to new addresses at their first sign-in, and say which was which", () => inApp(async (app) => {
    const { post, page, editionId } = await settingsDesk(app);
    const [bo, holder] = [await app.person(), await app.member()];
    const email = `new-${crypto.randomUUID()}@example.org`;
    await post("add-tier", { name: "Friend", price: "0" });
    const [tier] = (await page()).tiers;

    const sent = await post("comp", { emails: `${bo.email}, ${holder.email}\n<${email.toUpperCase()}>; nonsense`, tierId: String(tier.id) });
    expect(sent.actionData).toEqual({
      form: "comp-done",
      results: [{ email: bo.email, outcome: "issued" }, { email: holder.email, outcome: "has-ticket" }, { email, outcome: "invited" }],
      invalid: ["nonsense"],
    });
    expect((await post("comp", { emails: email })).actionData.results).toEqual([{ email, outcome: "already-invited" }]);

    const newcomer = await app.person({ email });
    const tickets = await app.db`select status, tier_id::int as tier from public.tickets where profile_id in (${bo.id}, ${newcomer.id}) and edition_id = ${editionId}`;
    expect(tickets).toEqual([{ status: "comp", tier: tier.id }, { status: "comp", tier: tier.id }]);
  }));

  test("a cancelled one never becomes a ticket", () => inApp(async (app) => {
    const { post, page } = await settingsDesk(app);
    const email = `new-${crypto.randomUUID()}@example.org`;
    await post("comp", { emails: email });
    expect((await page()).compInvitations).toMatchObject([{ email }]);
    await post("cancel-comp", { email });
    expect((await page()).compInvitations).toEqual([]);
    const newcomer = await app.person({ email });
    expect(await app.db`select 1 from public.tickets where profile_id = ${newcomer.id}`).toEqual([]);
  }));

  test("nothing is issued without a real address, or for another edition's tier", () => inApp(async (app) => {
    const { post } = await settingsDesk(app);
    const bo = await app.person();
    const other = await earlierEdition(app);
    const [tier] = await app.db<{ id: string }[]>`insert into public.ticket_tiers (edition_id, name, price_cents) values (${other.id}, 'Old', 0) returning id`;
    for (const fields of [{ emails: " ", tierId: "" }, { emails: "nonsense", tierId: "" }, { emails: bo.email, tierId: tier!.id }]) {
      const page = await post("comp", fields);
      expect(page.status, JSON.stringify(fields)).toBe(400);
      expect(page.actionData).toMatchObject({ form: "comp", input: fields.emails.trim(), error: expect.any(String) });
    }
    expect(await app.db`select 1 from public.tickets where profile_id = ${bo.id}`).toEqual([]);
  }));
});

describe("ticket tiers", () => {
  test("a tier is added, repriced and removed, and two can't share a name", () => inApp(async (app) => {
    const { post, page } = await settingsDesk(app);
    await post("add-tier", { name: "Supporter", price: "$25.50", sortOrder: "2" });
    await post("add-tier", { name: "Friend", price: "10", sortOrder: "1" });
    expect((await post("add-tier", { name: "Friend", price: "12" })).actionData.errors.name).toContain("already has this name");
    const [friend, supporter] = (await page()).tiers;
    expect(supporter).toMatchObject({ name: "Supporter", priceCents: 2550 });

    const clash = await post("update-tier", { tierId: String(friend.id), name: "Supporter", price: "10" });
    expect([clash.status, clash.actionData.tierId]).toEqual([400, friend.id]);
    expect((await post("update-tier", { tierId: String(friend.id), name: "Friend", price: "free" })).status).toBe(400);
    await post("update-tier", { tierId: String(friend.id), name: "Friend", price: "15", sortOrder: "3" });
    expect((await page()).tiers.map((t: { name: string; priceCents: number }) => [t.name, t.priceCents])).toEqual([["Supporter", 2550], ["Friend", 1500]]);
    expect((await post("delete-tier", { tierId: String(friend.id) })).location).toBe("/admin/limicon?saved=tier-deleted");
    expect((await page()).tiers).toHaveLength(1);
  }));

  test("one that someone has started checkout with stays, with the reason", () => inApp(async (app) => {
    const { post, page, editionId } = await settingsDesk(app);
    await post("add-tier", { name: "Supporter", price: "25" });
    const [tier] = (await page()).tiers;
    const buyer = await app.person();
    await app.db`insert into public.orders (edition_id, buyer_id, tier_id, status, amount_cents) values (${editionId}, ${buyer.id}, ${tier.id}, 'pending', 2500)`;
    const kept = await post("delete-tier", { tierId: String(tier.id) });
    expect([kept.status, kept.actionData.message]).toEqual([409, expect.stringContaining("started checkout")]);
    expect((await page()).tiers).toHaveLength(1);
  }));

  test("another edition's tier can't be changed or removed from here", () => inApp(async (app) => {
    const { post } = await settingsDesk(app);
    const other = await earlierEdition(app);
    const [tier] = await app.db`insert into public.ticket_tiers (edition_id, name, price_cents) values (${other.id}, 'Old', 500) returning *`;
    await post("update-tier", { tierId: tier!.id, name: "New", price: "1" });
    expect((await post("delete-tier", { tierId: tier!.id })).status).toBe(409);
    expect(await app.db`select * from public.ticket_tiers where id = ${tier!.id}`).toEqual([tier]);
  }));
});

test("a coupon is added, turned off and on, and removed only while nobody has used it", () => inApp(async (app) => {
  const { post, page, editionId } = await settingsDesk(app);
  const coupon = { code: "friends", amount: "50", kind: "percent" };
  expect((await post("add-coupon", coupon)).location).toBe("/admin/limicon?saved=coupon-added");
  const again = await post("add-coupon", { ...coupon, limited: true, maxUses: "5" });
  expect(again.actionData).toMatchObject({ input: { code: "FRIENDS", amount: "50", limited: true, maxUses: "5" }, errors: { code: expect.stringContaining("already") } });
  expect((await post("add-coupon", { ...coupon, code: "TOO MUCH", amount: "101" })).actionData.errors).toMatchObject({ code: expect.any(String), amount: expect.any(String) });

  const [{ id }] = (await page()).discountCodes;
  const active = async () => (await page()).discountCodes[0].active;
  await post("coupon-off", { codeId: String(id) });
  expect(await active()).toBe(false);
  await post("coupon-on", { codeId: String(id) });
  expect(await active()).toBe(true);

  const buyer = await app.person();
  const [order] = await app.db<{ id: string }[]>`
    insert into public.orders (edition_id, buyer_id, status, amount_cents, discount_code_id) values (${editionId}, ${buyer.id}, 'pending', 1000, ${id}) returning id
  `;
  expect((await post("delete-coupon", { codeId: String(id) })).status).toBe(409);
  await app.db`delete from public.orders where id = ${order!.id}`;
  await post("delete-coupon", { codeId: String(id) });
  expect((await page()).discountCodes).toEqual([]);
}));

describe("the event", () => {
  const event = {
    name: "Limicon Next", teaser: "Come", about: "",
    startDate: "2090-03-20", startTime: "10:00", startTimeZone: "America/Toronto",
    endDate: "2090-03-28", endTime: "23:30", endTimeZone: "America/Vancouver",
  };

  test("the days hosts may publish on follow its start and end, each in its own time zone", () => inApp(async (app) => {
    const { post, page, editionId } = await settingsDesk(app);
    expect((await post("event", event)).location).toBe("/admin/limicon?saved=event");
    const [saved] = await app.db`select starts_on::text, ends_on::text, starts_at, ends_at from public.editions where id = ${editionId}`;
    expect(saved).toEqual({ starts_on: "2090-03-20", ends_on: "2090-03-28", starts_at: new Date("2090-03-20T14:00:00Z"), ends_at: new Date("2090-03-29T06:30:00Z") });
    expect((await page()).eventInput).toMatchObject({ name: "Limicon Next", startTime: "10:00", endDate: "2090-03-28", endTime: "23:30" });
  }));

  test("a new image takes the old one out of storage, and keeping it leaves it there", () => inApp(async (app) => {
    const { post } = await settingsDesk(app);
    const [first, second] = [`${crypto.randomUUID()}.png`, `${crypto.randomUUID()}.png`];
    for (const key of [first, second]) await app.media.put(key, "picture");
    await post("event", { ...event, imageKey: first });
    await post("event", { ...event, imageKey: first, teaser: "Come along" });
    expect(app.media.files.has(first)).toBe(true);
    await post("event", { ...event, imageKey: second });
    expect([app.media.files.has(first), app.media.files.has(second)]).toEqual([false, true]);
  }));

  test("an end before the start, or an image from elsewhere, is refused with what was typed", () => inApp(async (app) => {
    const { post, page } = await settingsDesk(app);
    const before = (await page()).eventInput;
    const refused = await post("event", { ...event, endDate: "2090-03-19", imageKey: "https://evil.example/x.png" });
    expect(refused.status).toBe(400);
    expect(refused.actionData).toMatchObject({ form: "event", input: { name: "Limicon Next", endDate: "2090-03-19" }, errors: { endDate: expect.any(String), imageKey: expect.any(String) } });
    expect((await page()).eventInput).toEqual(before);
  }));
});

test("the switches save together, and an unticked one is off", () => inApp(async (app) => {
  const { post, page } = await settingsDesk(app);
  await post("settings", { registrationOpen: true });
  expect((await page()).settings).toEqual({ registrationOpen: true, hostFormOpen: false, analyticsOn: false });
  await post("settings", { hostFormOpen: true });
  expect((await page()).settings).toEqual({ registrationOpen: false, hostFormOpen: true, analyticsOn: false });
}));

test("member links replace the old ones, and one bad link saves none of them", () => inApp(async (app) => {
  const { post, page } = await settingsDesk(app);
  await post("links", { label: ["Miro", "", "Slack"], url: ["https://miro.example/b", "", "https://slack.example"] });
  const saved = [{ label: "Miro", url: "https://miro.example/b" }, { label: "Slack", url: "https://slack.example" }];
  expect((await page()).links).toEqual(saved);
  const refused = await post("links", { label: ["Map", "Bad"], url: ["https://map.example", "javascript:alert(1)"] });
  expect([refused.status, Object.keys(refused.actionData.errors)]).toEqual([400, ["1"]]);
  expect((await page()).links).toEqual(saved);
}));

test("an unknown intent is refused", () => inApp(async (app) => {
  const { post } = await settingsDesk(app);
  expect((await post("wipe")).status).toBe(400);
}));

describe("the registration form", () => {
  const field = (key: string, kind: string, label: string, linkUrl = "") => ({ key, kind, label, help: "", linkUrl, linkText: "" });
  /** The editor's post: one of each field per row, with the numbers of the required rows. */
  const rows = (fields: ReturnType<typeof field>[], required: number[] = []) => ({
    ...Object.fromEntries((["key", "kind", "label", "help", "linkUrl", "linkText"] as const).map((name) => [name, fields.map((f) => f[name])])),
    required: required.map(String),
  });

  test("rewording a question keeps the answers people gave, and a new question gets a key of its own", () => inApp(async (app) => {
    const clerk = await app.helper(["settings"]);
    const { id } = await app.edition();
    const bo = await app.member();
    const save = (body: ReturnType<typeof rows>) => app.as(clerk).post("/admin/limicon/form", body);
    await save(rows([field("", "short", "Your city")], [0]));
    const fields = async () => (await app.as(clerk).get("/admin/limicon/form")).data("routes/admin/registration-form").fields;
    const [city] = await fields();
    await app.db`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${bo.id}, ${id}, ${city.key}, 'Halifax')`;

    expect((await save(rows([field("", "short", "Your city"), field(city.key, "short", "Which city are you in?")]))).location).toBe("/admin/limicon?saved=form#tickets");
    const now = await fields();
    expect(now.map((f: { label: string; required: boolean }) => [f.label, f.required])).toEqual([["Your city", false], ["Which city are you in?", false]]);
    expect(new Set(now.map((f: { key: string }) => f.key)).size).toBe(2);
    const admin = await app.admin();
    expect((await app.as(admin).get(`/admin/users/${bo.id}`)).text).toMatch(/Which city are you in\?.*Halifax/);
  }));

  test("one bad row keeps the form as it was", () => inApp(async (app) => {
    const clerk = await app.helper(["settings"]);
    const before = (await app.as(clerk).get("/admin/limicon/form")).data("routes/admin/registration-form").fields;
    const refused = await app.as(clerk).post("/admin/limicon/form", rows([field("", "short", "Fine"), field("", "checkbox", "I agree", "javascript:alert(1)")]));
    expect([refused.status, refused.actionData.errors]).toEqual([400, { 1: { linkUrl: expect.any(String) } }]);
    expect((await app.as(clerk).get("/admin/limicon/form")).data("routes/admin/registration-form").fields).toEqual(before);
  }));
});
