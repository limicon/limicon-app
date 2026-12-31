import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import { purgeGuestRegistrations } from "../../lib/guest-registration.server";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

afterEach(() => vi.unstubAllGlobals());

const CONTACT = { intent: "contact", firstName: "Ada", lastName: "Lovelace", city: "Toronto", country: "Canada" };
const QUESTIONS = { intent: "questions", heard_about: "A friend", contribution: "Songs" };
const AGREED = { intent: "tickets", agree_code_of_conduct: true, agree_privacy_policy: true, confirm_contacts: true, confirm_faq: true };

/** A year before the test's own edition, unlikely to be another test's. */
const earlierYear = () => 2200 + Math.floor(Math.random() * 700);

/** Opens registration, with a $50 and a $0 ticket. */
async function openSales(app: TestApp) {
  const { id, year } = await app.edition();
  await app.db`update public.editions set registration_open = true where id = ${id}`;
  const tier = async (name: string, cents: number) => {
    const [row] = await app.db<{ id: string }[]>`insert into public.ticket_tiers (edition_id, name, price_cents) values (${id}, ${name}, ${cents}) returning id`;
    return Number(row!.id);
  };
  app.env.STRIPE_SECRET_KEY = "sk_test_x";
  return { editionId: id, year, standard: await tier("Standard", 5000), free: await tier("Scholarship", 0) };
}

/** Someone who has answered everything and has only paying left. */
async function readyToPay(app: TestApp, tierId: number) {
  const who = await app.person({ first: "", last: "" });
  for (const step of [CONTACT, QUESTIONS, { ...AGREED, tierId }]) expect((await app.as(who).post("/tickets", step)).location).toBe("/tickets");
  return who;
}

/** Stripe, with its Checkout pages in memory: `pages` holds each one, and `asked` what was asked of it. */
function stubStripe() {
  const pages = new Map<string, any>();
  const asked: string[] = [];
  const problem = { status: null as number | null };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = String(url).replace("https://api.stripe.com/v1", "");
    asked.push(`${init.method} ${path}`);
    if (problem.status) return Response.json({ error: { message: "Down" } }, { status: problem.status });
    if (path === "/checkout/sessions") {
      const body = new URLSearchParams(String(init.body));
      const id = `cs_test_${pages.size + 1}`;
      pages.set(id, {
        id, url: `https://checkout.stripe.com/${id}`, status: "open", payment_status: "unpaid", form: body,
        amount_total: Number(body.get("line_items[0][price_data][unit_amount]")), client_reference_id: body.get("client_reference_id"), metadata: {},
      });
      return Response.json(pages.get(id));
    }
    const [, , , id, expire] = path.split("/");
    const page = pages.get(id!);
    if (!page) return Response.json({ error: { message: "No such session" } }, { status: 404 });
    if (expire) page.status = "expired";
    return Response.json(page);
  });
  const pay = (id: string) => Object.assign(pages.get(id), { status: "complete", payment_status: "paid" });
  return { pages, asked, pay, problem };
}

const ordersOf = async (app: TestApp, who: Person) =>
  [...(await app.db`select status, amount_cents as cents, discount_cents as off, stripe_checkout_session_id as page from public.orders where buyer_id = ${who.id} order by id`)];
const ticketOf = async (app: TestApp, who: Person) =>
  (await app.db`select status, amount_paid_cents as cents from public.tickets where profile_id = ${who.id}`)[0] ?? null;

describe("registering", () => {
  test("while closed takes nobody's answers or money but an admin's", () => inApp(async (app) => {
    await app.edition();
    const ada = await app.person();
    // The site's Register buttons say so rather than lead here.
    const registers = async (who: Person | null) => (await app.as(who).get("/faq")).data("routes/public/layout").canRegister;
    expect([await registers(null), await registers(ada), await registers(await app.member()), await registers(await app.admin())]).toEqual([false, false, true, true]);
    expect((await app.as(ada).get("/tickets")).text).toContain("Registration isn't open yet");
    await app.as(ada).post("/tickets", CONTACT);
    expect(await app.db`select 1 from public.registrations where profile_id = ${ada.id}`).toHaveLength(0);
    expect((await app.visitor.get("/tickets")).text).toContain("Registration isn't open yet");
    for (const fields of [CONTACT, { intent: "email", email: "a@example.org" }]) expect((await app.visitor.post("/tickets", fields)).location).toBe("/tickets");
    expect(await app.db`select 1 from public.guest_registrations where edition_id = ${(await app.edition()).id}`).toHaveLength(0);
    expect(app.auth.signInWithOtp).not.toHaveBeenCalled();
    expect((await app.as(await app.admin()).get("/tickets")).text).toContain("Registration is closed to the public");
  }));

  test("saves each step, and comes back to the first one left", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const ada = await app.person({ first: "", last: "" });
    const step = async () => (await app.as(ada).get("/tickets")).data("routes/public/tickets").form.step;
    expect(await step()).toBe("contact");
    // A later step can't be opened or posted early.
    expect((await app.as(ada).get("/tickets?step=payment")).data("routes/public/tickets").form.step).toBe("contact");
    expect((await app.as(ada).post("/tickets", QUESTIONS)).location).toBe("/tickets");
    expect(await step()).toBe("contact");

    await app.as(ada).post("/tickets", CONTACT);
    expect(await step()).toBe("questions");
    await app.as(ada).post("/tickets", QUESTIONS);
    expect(await step()).toBe("tickets");
    await app.as(ada).post("/tickets", { ...AGREED, tierId: standard });
    expect(await step()).toBe("payment");
    // Going back shows what was saved.
    const back = await app.as(ada).get("/tickets?step=contact");
    expect(back.data("routes/public/tickets").form).toMatchObject({ step: "contact", tierId: standard, input: { firstName: "Ada", answers: { city: "Toronto" } } });
  }));

  test("queues the still-interested email when someone starts, but not while closed", () => inApp(async (app) => {
    const ada = await app.person({ first: "", last: "" });
    const queued = async () =>
      (await app.db`select 1 from public.email_outbox where automation = 'registration_unfinished' and profile_id = ${ada.id}`).length;
    await app.as(ada).get("/tickets");
    expect(await queued()).toBe(0);
    await openSales(app);
    await app.as(ada).get("/tickets");
    await app.as(ada).get("/tickets");
    expect(await queued()).toBe(1);
  }));

  test("asks again for what's missing, keeps what was typed and saves nothing", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const other = await app.newEdition(earlierYear());
    const [stranger] = await app.db<{ id: string }[]>`insert into public.ticket_tiers (edition_id, name, price_cents) values (${other.id}, 'Old', 1) returning id`;
    const ada = await app.person({ first: "", last: "" });
    const refused = await app.as(ada).post("/tickets", { ...CONTACT, city: "" });
    expect(refused.status).toBe(400);
    expect(Object.keys(refused.actionData.errors).sort()).toEqual(["city"]);
    expect(refused.text).toContain("Some answers need fixing");
    expect(refused.html).toContain('value="Lovelace"');
    expect(await app.db`select 1 from public.registrations where profile_id = ${ada.id}`).toHaveLength(0);

    await app.as(ada).post("/tickets", CONTACT);
    const silent = await app.as(ada).post("/tickets", { ...QUESTIONS, heard_about: " " });
    expect([silent.status, Object.keys(silent.actionData.errors)]).toEqual([400, ["heard_about"]]);
    await app.as(ada).post("/tickets", QUESTIONS);
    const unticked = await app.as(ada).post("/tickets", { ...AGREED, agree_code_of_conduct: false, tierId: stranger!.id });
    expect([unticked.status, Object.keys(unticked.actionData.errors).sort()]).toEqual([400, ["agree_code_of_conduct", "tierId"]]);
    // A tier picked before the mistake stays picked.
    expect((await app.as(ada).post("/tickets", { ...AGREED, confirm_faq: false, tierId: standard })).actionData.tierId).toBe(standard);
    expect((await app.as(ada).get("/tickets")).data("routes/public/tickets").form.next).toBe("tickets");
  }));

  test("fills in last time's contact details for someone returning, but not their agreements", () => inApp(async (app) => {
    const { editionId } = await openSales(app);
    const ada = await app.person();
    const earlier = await app.newEdition(earlierYear());
    for (const [question, answer] of [["city", "Halifax"], ["agree_code_of_conduct", "yes"], ["hope", "Rest"]]) {
      await app.db`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${ada.id}, ${earlier.id}, ${question!}, ${answer!})`;
    }
    const page = await app.as(ada).get("/tickets");
    expect(page.text).toContain("Welcome back!");
    expect(page.data("routes/public/tickets").form.input.answers.city).toBe("Halifax");
    // Shown to check, and saved only when they say so.
    expect(await app.db`select 1 from public.registration_answers where profile_id = ${ada.id} and edition_id = ${editionId}`).toHaveLength(0);
  }));

  test("sends a deactivated account to why, and starts no checkout for it", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    await app.db`update public.profiles set deactivated_at = now() where id = ${ada.id}`;
    expect((await app.as(ada).get("/tickets")).location).toBe("/members-only");
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).location).toBe("/members-only");
    expect(stripe.asked).toEqual([]);
  }));
});

describe("a comp ticket's holder", () => {
  test("registers while sales are closed, without choosing or paying, then goes in", () => inApp(async (app) => {
    await app.edition();
    const stripe = stubStripe();
    app.env.STRIPE_SECRET_KEY = "sk_test_x";
    const ada = await app.person({ first: "", last: "" });
    await app.ticket(ada, "comp", { registered: false });
    expect((await app.as(ada).get("/tickets")).text).toContain("You have a free ticket");
    await app.as(ada).post("/tickets", CONTACT);
    await app.as(ada).post("/tickets", QUESTIONS);
    await app.as(ada).post("/tickets", AGREED);
    for (const intent of ["checkout", "coupon"]) expect((await app.as(ada).post("/tickets", { intent })).location).toBe("/tickets");
    expect((await app.as(ada).get("/tickets")).location).toBe("/tickets?paid=free");
    expect((await app.as(ada).get("/tickets?paid=free")).text).toContain("There was nothing to pay");
    expect(await app.db`select welcome_step as step from public.registrations where profile_id = ${ada.id}`).toEqual([{ step: "tour" }]);
    expect(stripe.asked).toEqual([]);
    expect(await ordersOf(app, ada)).toEqual([]);
  }));
});

describe("paying", () => {
  test("goes to Stripe for the tier's price, and coming back paid gives the ticket", () => inApp(async (app) => {
    const { standard, year } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    // The price comes from the app, whatever the form says.
    const page = await app.as(ada).post("/tickets", { intent: "checkout", amountCents: 1, tierId: 0 });
    expect([page.status, page.location]).toEqual([303, "https://checkout.stripe.com/cs_test_1"]);
    const { form } = stripe.pages.get("cs_test_1");
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("5000");
    expect(form.get("line_items[0][price_data][product_data][name]")).toBe(`Limicon ${year} ticket: Standard`);
    expect(form.get("customer_email")).toBe(ada.email);
    expect(await ordersOf(app, ada)).toEqual([{ status: "pending", cents: 5000, off: 0, page: "cs_test_1" }]);

    // Back without paying, then having paid, with registration closed meanwhile.
    expect((await app.as(ada).get("/tickets?session=cs_test_1")).location).toBe("/tickets");
    expect(await ticketOf(app, ada)).toBeNull();
    stripe.pay("cs_test_1");
    await app.db`update public.editions set registration_open = false where id = ${(await app.edition()).id}`;
    expect((await app.as(ada).get("/tickets?session=cs_test_1")).location).toBe("/tickets?paid=1");
    expect(await ticketOf(app, ada)).toEqual({ status: "paid", cents: 5000 });
    expect((await app.as(ada).get("/tickets?paid=1")).text).toContain("Your ticket is paid");
    // Nothing more to buy.
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).location).toBe("/tickets");
    expect((await app.as(ada).get("/tickets")).text).toContain("You already have a ticket");
    expect(await ordersOf(app, ada)).toHaveLength(1);
  }));

  test("a made-up return address gives nothing, and never reaches another of Stripe's addresses", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    for (const session of ["cs_test_none", "../customers", "cs_x/expire"]) {
      expect((await app.as(ada).get(`/tickets?session=${encodeURIComponent(session)}`)).location).toBe("/tickets");
    }
    expect(stripe.asked).toEqual(["GET /checkout/sessions/cs_test_none"]);
    expect(await ticketOf(app, ada)).toBeNull();
  }));

  test("a slow payment shows as processing, and can't be made twice", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    await app.as(ada).post("/tickets", { intent: "checkout" });
    stripe.pages.get("cs_test_1").status = "complete";
    const back = await app.as(ada).get("/tickets?session=cs_test_1");
    expect(back.location).toBe("/tickets?paid=1");
    expect(await ticketOf(app, ada)).toBeNull();
    const again = await app.as(ada).post("/tickets", { intent: "checkout" });
    expect([again.status, again.actionData.checkoutError]).toEqual([409, expect.stringContaining("still processing")]);
    expect(stripe.pages.size).toBe(1);
  }));

  test("starting over closes the first page, and finding it already paid takes that payment instead", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    await app.as(ada).post("/tickets", { intent: "checkout" });
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).location).toBe("https://checkout.stripe.com/cs_test_2");
    expect(stripe.pages.get("cs_test_1").status).toBe("expired");
    expect(await ordersOf(app, ada)).toMatchObject([{ status: "pending", page: "cs_test_2" }]);
    stripe.pay("cs_test_2");
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).location).toBe("/tickets?paid=1");
    expect(stripe.pages.size).toBe(2);
    expect(await ticketOf(app, ada)).toEqual({ status: "paid", cents: 5000 });
  }));

  test("someone given a ticket while paying is told they'll be refunded", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    await app.as(ada).post("/tickets", { intent: "checkout" });
    stripe.pay("cs_test_1");
    await app.ticket(ada, "comp");
    const { logged } = app;
    expect((await app.as(ada).get("/tickets?session=cs_test_1")).location).toBe("/tickets?paid=again");
    expect(logged.flat()).toContain("Paid order for someone who already holds a ticket");
    expect((await app.as(ada).get("/tickets?paid=again")).text).toContain("we'll refund it");
  }));

  test("needs every step done, sales switched on and a tier that's still sold", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const early = await app.person();
    expect((await app.as(early).post("/tickets", { intent: "checkout" })).location).toBe("/tickets");
    const ada = await readyToPay(app, standard);
    delete app.env.STRIPE_SECRET_KEY;
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).actionData).toEqual({ checkoutError: "Ticket sales aren't open yet." });
    app.env.STRIPE_SECRET_KEY = "sk_test_x";
    await app.db`delete from public.ticket_tiers where id = ${standard}`;
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).location).toBe("/tickets");
    expect((await app.as(ada).get("/tickets")).data("routes/public/tickets").form.step).toBe("tickets");
    expect(stripe.asked).toEqual([]);
    expect([await ordersOf(app, early), await ordersOf(app, ada)]).toEqual([[], []]);
  }));

  test("when Stripe is down says to try again, and leaves no order behind", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, standard);
    stripe.problem.status = 500;
    const { logged } = app;
    const page = await app.as(ada).post("/tickets", { intent: "checkout" });
    expect([page.status, page.actionData]).toEqual([502, { checkoutError: "Stripe didn't open a checkout page. Try again in a moment." }]);
    expect(page.text).toContain("Try again in a moment");
    expect(JSON.stringify(logged)).toContain("Stripe 500: Down");
    expect(await ordersOf(app, ada)).toEqual([]);
  }));

  test("a free ticket needs no Stripe page", () => inApp(async (app) => {
    const { free } = await openSales(app);
    const stripe = stubStripe();
    const ada = await readyToPay(app, free);
    expect((await app.as(ada).post("/tickets", { intent: "checkout" })).location).toBe("/tickets?paid=free");
    expect(await ticketOf(app, ada)).toEqual({ status: "paid", cents: 0 });
    expect(stripe.asked).toEqual([]);
  }));
});

describe("a coupon", () => {
  const code = async (app: TestApp, fields: { code: string; kind?: string; value: number; maxUses?: number | null; active?: boolean }) => {
    const { kind = "percent", maxUses = null, active = true } = fields;
    await app.db`
      insert into public.discount_codes (edition_id, code, kind, value, max_uses, active)
      values (${(await app.edition()).id}, ${fields.code}, ${kind}, ${fields.value}, ${maxUses}, ${active})
    `;
  };

  test("is checked before paying, and takes its discount off what Stripe charges", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    await code(app, { code: "HALF", value: 50 });
    const ada = await readyToPay(app, standard);
    expect((await app.as(ada).post("/tickets", { intent: "coupon", coupon: " half " })).actionData).toEqual({ coupon: { code: "HALF", kind: "percent", value: 50 } });
    expect(await ordersOf(app, ada)).toEqual([]);
    await app.as(ada).post("/tickets", { intent: "checkout", coupon: "half" });
    expect(stripe.pages.get("cs_test_1").amount_total).toBe(2500);
    expect(await ordersOf(app, ada)).toEqual([{ status: "pending", cents: 2500, off: 2500, page: "cs_test_1" }]);
    // Only a limited code's page closes early.
    expect(stripe.pages.get("cs_test_1").form.get("expires_at")).toBeNull();
  }));

  test("that's wrong, off, used up or blank is refused, and never charged at full price instead", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    await code(app, { code: "OFF", value: 50, active: false });
    await code(app, { code: "ONCE", value: 50, maxUses: 1 });
    const [ada, grace] = [await readyToPay(app, standard), await readyToPay(app, standard)];
    await app.as(grace).post("/tickets", { intent: "checkout", coupon: "ONCE" });
    const closes = Number(stripe.pages.get("cs_test_1").form.get("expires_at")) * 1000 - Date.now();
    expect(closes).toBeGreaterThan(30 * 60_000);
    expect(closes).toBeLessThan(35 * 60_000);

    for (const [coupon, problem] of [["NOPE", "isn't valid"], ["OFF", "isn't valid"], ["ONCE", "no uses left"]]) {
      for (const intent of ["coupon", "checkout"]) {
        const page = await app.as(ada).post("/tickets", { intent, coupon });
        expect([page.status, page.actionData.couponError], `${intent} ${coupon}`).toEqual([400, expect.stringContaining(problem!)]);
      }
    }
    expect((await app.as(ada).post("/tickets", { intent: "coupon", coupon: " " })).actionData).toEqual({ couponError: "Enter a coupon code." });
    expect(stripe.pages.size).toBe(1);
    expect(await ordersOf(app, ada)).toEqual([]);
  }));

  test("for the whole price gives the ticket at once, and its one use is spent", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const stripe = stubStripe();
    await code(app, { code: "GIFT", value: 100, maxUses: 1 });
    const [ada, grace] = [await readyToPay(app, standard), await readyToPay(app, standard)];
    expect((await app.as(ada).post("/tickets", { intent: "checkout", coupon: "GIFT" })).location).toBe("/tickets?paid=free");
    expect(await ticketOf(app, ada)).toEqual({ status: "paid", cents: 0 });
    expect(await ordersOf(app, ada)).toMatchObject([{ status: "paid", cents: 0, off: 5000 }]);
    expect((await app.as(grace).post("/tickets", { intent: "checkout", coupon: "GIFT" })).status).toBe(400);
    expect(await ticketOf(app, grace)).toBeNull();
    expect(stripe.asked).toEqual([]);
  }));
});

/** Someone's browser before they have an account: it keeps the registration's cookie, as theirs would. */
function browser(app: TestApp) {
  let cookie: string | undefined;
  const keep = (page: Awaited<ReturnType<TestApp["visitor"]["get"]>>) => {
    for (const set of page.headers.getSetCookie()) {
      const found = /^limicon-registration=([^;]*)/.exec(set);
      if (found) cookie = found[1] ? `limicon-registration=${found[1]}` : undefined;
    }
    return page;
  };
  return {
    get: async (path: string, who: Person | null = null) => keep(await app.as(who).get(path, { cookie })),
    post: async (path: string, fields: Parameters<TestApp["visitor"]["post"]>[1], who: Person | null = null) => keep(await app.as(who).post(path, fields, { cookie })),
    get cookie() { return cookie; },
  };
}
type Browser = ReturnType<typeof browser>;

describe("registering without an account", () => {
  const steps = async (ada: Browser, tierId: number) => {
    for (const step of [CONTACT, QUESTIONS, { ...AGREED, tierId }]) expect((await ada.post("/tickets", step)).location).toBe("/tickets");
  };
  /** Through to having paid on Stripe's page and come back. */
  const pay = async (ada: Browser, stripe: ReturnType<typeof stubStripe>, tierId: number, payer = "card@example.org") => {
    await steps(ada, tierId);
    await ada.post("/tickets", { intent: "checkout" });
    const id = [...stripe.pages.keys()].at(-1)!;
    stripe.pay(id);
    stripe.pages.get(id).customer_details = { email: payer };
    expect((await ada.get(`/tickets?session=${id}`)).location).toBe("/tickets?paid=1");
    return id;
  };
  /** Asks to connect `who`'s address, then opens the email's link in `where`. */
  const verify = async (app: TestApp, ada: Browser, who: Person, where: Browser = ada) => {
    expect((await ada.post("/tickets", { intent: "email", email: who.email })).text).toContain(`We sent an email to ${who.email}`);
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: who.id } }, error: null });
    return where.post("/auth/callback", { token_hash: "x" });
  };
  const unconnected = async (app: TestApp) => (await app.as(await app.admin()).get("/admin")).data("routes/admin/overview").overview.unconnected;

  test("goes through every step and pays before giving an email, and verifying one gives the ticket", () => inApp(async (app) => {
    const { standard, editionId } = await openSales(app);
    const stripe = stubStripe();
    const ada = browser(app);
    // "new" skips the question for returning members, which other tests' people may bring up.
    const first = await ada.get("/tickets?new");
    expect(first.text).toContain("Already have an account? Sign in");
    expect(first.html).not.toContain('type="email"');
    await pay(ada, stripe, standard);
    expect(stripe.pages.get("cs_test_1").form.get("customer_email")).toBeNull();

    const connect = await ada.get("/tickets?paid=1");
    expect(connect.text).toContain("Your payment went through. Thank you!");
    expect(connect.text).toContain("your Limicon account will be created");
    // Nothing they do now can charge them again.
    for (const fields of [CONTACT, { intent: "checkout" }]) expect((await ada.post("/tickets", fields)).location).toBe("/tickets");
    expect(stripe.pages.size).toBe(1);
    expect(await unconnected(app)).toMatchObject([{ name: "Ada Lovelace", email: "card@example.org", amountCents: 5000, paidTwice: null }]);

    const account = await app.person({ first: "", last: "" });
    expect((await verify(app, ada, account)).location).toBe("/members?arrived");
    expect(ada.cookie).toBeUndefined();
    expect(await ticketOf(app, account)).toEqual({ status: "paid", cents: 5000 });
    expect(await app.db`select first_name, last_name from public.profiles where id = ${account.id}`).toEqual([{ first_name: "Ada", last_name: "Lovelace" }]);
    const answers = await app.db`select question from public.registration_answers where profile_id = ${account.id} order by 1`;
    expect(answers.map((a) => a.question)).toEqual(["agree_code_of_conduct", "agree_privacy_policy", "city", "confirm_contacts", "confirm_faq", "contribution", "country", "heard_about"]);
    expect((await app.as(account).get("/members")).data("routes/members/home").tourStop).toBe(0);
    // Nothing's left behind, the emails to finish included.
    expect(await app.db`select 1 from public.guest_registrations where edition_id = ${editionId}`).toHaveLength(0);
    expect(await app.db`select 1 from public.email_outbox where guest_id is not null`).toHaveLength(0);
    expect(await unconnected(app)).toEqual([]);
  }));

  test("a mistyped address can be corrected, and the code works in place of the link", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const ada = browser(app);
    await pay(ada, stubStripe(), standard);
    const account = await app.person();
    await ada.post("/tickets", { intent: "email", email: "tpyo@example.org" });
    expect((await ada.get("/tickets")).html).toContain('value="tpyo@example.org"');
    expect((await ada.post("/tickets", { intent: "email", email: "nope" })).status).toBe(400);
    await ada.post("/tickets", { intent: "email", email: account.email });
    const wrong = await ada.post("/tickets", { intent: "code", email: account.email, code: "000000" });
    expect([wrong.status, wrong.text]).toEqual([400, expect.stringContaining("That code didn't work")]);
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: account.id } }, error: null });
    expect((await ada.post("/tickets", { intent: "code", email: account.email, code: "123456" })).location).toBe("/members?arrived");
    expect(await ticketOf(app, account)).toMatchObject({ status: "paid" });
  }));

  test("the link works on another device, where the account keeps the name it had", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const ada = browser(app);
    await pay(ada, stubStripe(), standard);
    const account = await app.person({ first: "Augusta", last: "King" });
    expect((await verify(app, ada, account, browser(app))).location).toBe("/members?arrived");
    expect(await ticketOf(app, account)).toMatchObject({ status: "paid" });
    expect(await app.db`select first_name from public.profiles where id = ${account.id}`).toEqual([{ first_name: "Augusta" }]);
  }));

  test("connecting with Google works only from the browser that paid", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const ada = browser(app);
    await pay(ada, stubStripe(), standard);
    const [account, stranger] = [await app.person(), await app.person()];
    const google = async (who: Person, where: Browser) => {
      app.auth.exchangeCodeForSession.mockResolvedValueOnce({ data: { user: { id: who.id } }, error: null });
      return (await where.get("/auth/callback?code=x")).location;
    };
    // Signing in without having asked to connect takes nothing.
    await google(account, ada);
    expect(await ticketOf(app, account)).toBeNull();
    await ada.post("/tickets", { intent: "google" });
    await google(stranger, browser(app));
    expect(await ticketOf(app, stranger)).toBeNull();
    expect(await google(account, ada)).toBe("/members?arrived");
    expect(await ticketOf(app, account)).toMatchObject({ status: "paid" });
  }));

  test("someone signed in by the time they've paid is asked before their account takes the ticket", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const ada = browser(app);
    await pay(ada, stubStripe(), standard);
    const account = await app.person();
    expect((await ada.get("/tickets", account)).text).toContain(`You're signed in as ${account.email}`);
    expect(await ticketOf(app, account)).toBeNull();
    expect((await ada.post("/tickets", { intent: "connect" }, account)).location).toBe("/members?arrived");
    expect(await ticketOf(app, account)).toMatchObject({ status: "paid" });
  }));

  test("someone who already had a ticket is told of a refund, and admins see it until it's marked", () => inApp(async (app) => {
    const { standard } = await openSales(app);
    const ada = browser(app);
    await pay(ada, stubStripe(), standard);
    const account = await app.member({ first: "Ada" });
    const { logged } = app;
    expect((await verify(app, ada, account)).location).toBe("/tickets?paid=again");
    expect(logged.flat()).toContain("Paid order for someone who already holds a ticket");
    expect((await app.as(account).get("/tickets?paid=again")).text).toContain("we'll refund it");
    const [order] = await unconnected(app);
    expect(order).toMatchObject({ paidTwice: account.id, amountCents: 5000 });
    expect((await app.as(await app.helper(["website"])).post("/admin", { refunded: order.orderId })).status).toBe(403);
    await app.as(await app.helper(["orders"])).post("/admin", { refunded: order.orderId });
    expect(await unconnected(app)).toEqual([]);
    expect(await ticketOf(app, account)).toMatchObject({ status: "paid" });
  }));

  test("the emailed link finishes on another browser, even once registration has closed", () => inApp(async (app) => {
    const { standard, editionId } = await openSales(app);
    const ada = browser(app);
    await pay(ada, stubStripe(), standard);
    await app.db`update public.editions set registration_open = false where id = ${editionId}`;
    const phone = browser(app);
    expect((await phone.get("/tickets")).text).toContain("Registration isn't open yet");
    expect((await phone.get(`/tickets?finish=${ada.cookie!.split("=")[1]}`)).location).toBe("/tickets");
    expect((await phone.get("/tickets")).text).toContain("Your payment went through");
    expect((await browser(app).get("/tickets?finish=nonsense")).location).toBe("/tickets");
    // Paying can also come back in a browser that never had the cookie.
    const other = browser(app);
    await other.get("/tickets?session=cs_test_1");
    expect(other.cookie).toBe(ada.cookie);
  }));

  test("a free ticket waits for the email, and isn't given if it's no longer free", () => inApp(async (app) => {
    const { free, standard, editionId } = await openSales(app);
    const stripe = stubStripe();
    const [ada, grace] = [browser(app), browser(app)];
    await steps(ada, free);
    expect((await ada.post("/tickets", { intent: "checkout" })).location).toBe("/tickets");
    expect((await ada.get("/tickets")).text).toContain("There's nothing to pay");
    // They can still go back and change something.
    expect((await ada.get("/tickets?step=tickets")).data("routes/public/tickets").form.step).toBe("tickets");
    const account = await app.person();
    expect((await verify(app, ada, account)).location).toBe("/members?arrived");
    expect(await ticketOf(app, account)).toEqual({ status: "paid", cents: 0 });

    await app.db`insert into public.discount_codes (edition_id, code, kind, value, active) values (${editionId}, 'GIFT', 'percent', 100, true)`;
    await steps(grace, standard);
    await grace.post("/tickets", { intent: "checkout", coupon: "GIFT" });
    await app.db`update public.discount_codes set active = false where edition_id = ${editionId}`;
    const late = await app.person();
    expect((await verify(app, grace, late)).location).toBe("/tickets");
    expect(await ticketOf(app, late)).toBeNull();
    expect((await app.as(late).get("/tickets")).data("routes/public/tickets").form.step).toBe("payment");
    expect(stripe.asked).toEqual([]);
  }));

  test("signing in partway brings along what was typed, but nobody else's account gets it", () => inApp(async (app) => {
    await openSales(app);
    const ada = browser(app);
    await ada.post("/tickets", CONTACT);
    const [account, other] = [await app.person({ first: "Old" }), await app.person()];
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: other.id } }, error: null });
    await browser(app).post("/auth/callback", { token_hash: "x" });
    expect((await app.as(other).get("/tickets")).data("routes/public/tickets").form.step).toBe("contact");
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: account.id } }, error: null });
    await ada.post("/auth/callback", { token_hash: "x" });
    const { form } = (await app.as(account).get("/tickets?step=contact")).data("routes/public/tickets");
    expect([form.next, form.input.firstName, form.input.answers.city]).toEqual(["questions", "Ada", "Toronto"]);
  }));

  test("details left unpaid for 30 days are erased, and paid ones aren't", () => inApp(async (app) => {
    const { standard, editionId } = await openSales(app);
    const [left, paid] = [browser(app), browser(app)];
    await steps(left, standard);
    await pay(paid, stubStripe(), standard);
    await app.db`update public.guest_registrations set updated_at = now() - interval '31 days' where edition_id = ${editionId}`;
    await purgeGuestRegistrations(app.db);
    expect((await left.get("/tickets?new")).data("routes/public/tickets").form).toMatchObject({ step: "contact", input: { firstName: "" } });
    expect((await paid.get("/tickets")).text).toContain("Your payment went through");
  }));
});

describe("whether someone's new", () => {
  test("is asked once someone has registered for an earlier Limicon, and either answer goes on from there", () => inApp(async (app) => {
    await openSales(app);
    const earlier = await app.newEdition(earlierYear());
    const ada = await app.person();
    await app.db`insert into public.registration_answers (profile_id, edition_id, question, answer) values (${ada.id}, ${earlier.id}, 'city', 'Halifax')`;

    const grace = browser(app);
    expect((await grace.get("/tickets")).text).toContain("Are you new to Limicon, or a returning member?");
    expect((await grace.get("/tickets?new")).data("routes/public/tickets").form.step).toBe("contact");
    await grace.post("/tickets?new", CONTACT);
    expect((await grace.get("/tickets")).data("routes/public/tickets").form.step).toBe("questions");

    // Returning: sign in, then their details are filled in.
    const back = browser(app);
    expect((await back.get("/tickets?returning")).html).toContain('type="email"');
    expect((await back.post("/tickets?returning", { intent: "email", email: ada.email })).text).toContain(`We sent an email to ${ada.email}`);
    app.auth.verifyOtp.mockResolvedValueOnce({ data: { user: { id: ada.id } }, error: null });
    expect((await back.post("/tickets?returning", { intent: "code", email: ada.email, code: "123456" })).location).toBe("/tickets");
    const page = await app.as(ada).get("/tickets");
    expect(page.data("routes/public/tickets").form.input.answers.city).toBe("Halifax");
    expect(page.text).toContain("Welcome back!");
  }));
});
