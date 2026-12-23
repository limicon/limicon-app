import { afterEach, describe, expect, test, vi } from "vitest";

import { connectTestApp, type TestApp } from "../../test/app";
import type { Person } from "../../test/factories";

const { inApp } = connectTestApp();

afterEach(() => vi.unstubAllGlobals());

const CONTACT = { intent: "contact", firstName: "Ada", lastName: "Lovelace", city: "Toronto", country: "Canada" };
const QUESTIONS = { intent: "questions", hope: "New friends", agree_code_of_conduct: true, agree_privacy_policy: true, confirm_contacts: true, confirm_faq: true };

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
  expect((await app.as(who).post("/tickets", { ...CONTACT, tierId })).location).toBe("/tickets");
  expect((await app.as(who).post("/tickets", QUESTIONS)).location).toBe("/tickets");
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
  test("starts with an email address, whose link comes back to sign in", () => inApp(async (app) => {
    await openSales(app);
    const page = await app.visitor.post("/tickets", { intent: "email", email: " Ada@Example.org " });
    expect(page.text).toContain("We sent a link to ada@example.org");
    expect(app.auth.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ email: "ada@example.org" }));
    // Anything else a visitor posts, such as a form from before they were signed out, starts over.
    expect((await app.visitor.post("/tickets", CONTACT)).location).toBe("/tickets");
  }));

  test("while closed takes nobody's answers or money but an admin's", () => inApp(async (app) => {
    await app.edition();
    const ada = await app.person();
    // The site's Register buttons say so rather than lead here.
    const registers = async (who: Person | null) => (await app.as(who).get("/faq")).data("routes/public/layout").canRegister;
    expect([await registers(null), await registers(ada), await registers(await app.member()), await registers(await app.admin())]).toEqual([false, false, true, true]);
    expect((await app.as(ada).get("/tickets")).text).toContain("Registration isn't open yet");
    await app.as(ada).post("/tickets", CONTACT);
    expect(await app.db`select 1 from public.registrations where profile_id = ${ada.id}`).toHaveLength(0);
    expect((await app.visitor.post("/tickets", { intent: "email", email: "a@example.org" })).location).toBe("/tickets");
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

    await app.as(ada).post("/tickets", { ...CONTACT, tierId: standard });
    expect(await step()).toBe("questions");
    await app.as(ada).post("/tickets", QUESTIONS);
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
    const refused = await app.as(ada).post("/tickets", { ...CONTACT, city: "", tierId: stranger!.id });
    expect(refused.status).toBe(400);
    expect(Object.keys(refused.actionData.errors).sort()).toEqual(["city", "tierId"]);
    expect(refused.text).toContain("Some answers need fixing");
    expect(refused.html).toContain('value="Lovelace"');
    expect(await app.db`select 1 from public.registrations where profile_id = ${ada.id}`).toHaveLength(0);

    await app.as(ada).post("/tickets", { ...CONTACT, tierId: standard });
    const unticked = await app.as(ada).post("/tickets", { ...QUESTIONS, agree_code_of_conduct: false });
    expect([unticked.status, Object.keys(unticked.actionData.errors)]).toEqual([400, ["agree_code_of_conduct"]]);
    expect((await app.as(ada).get("/tickets")).data("routes/public/tickets").form.next).toBe("questions");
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
  test("registers while sales are closed, without choosing or paying, then goes on to their profile", () => inApp(async (app) => {
    await app.edition();
    const stripe = stubStripe();
    app.env.STRIPE_SECRET_KEY = "sk_test_x";
    const ada = await app.person({ first: "", last: "" });
    await app.ticket(ada, "comp", { registered: false });
    expect((await app.as(ada).get("/tickets")).text).toContain("You have a free ticket");
    await app.as(ada).post("/tickets", CONTACT);
    await app.as(ada).post("/tickets", QUESTIONS);
    for (const intent of ["checkout", "coupon"]) expect((await app.as(ada).post("/tickets", { intent })).location).toBe("/tickets");
    expect((await app.as(ada).get("/tickets")).location).toBe("/tickets?paid=free");
    expect((await app.as(ada).get("/tickets?paid=free")).text).toContain("There was nothing to pay");
    expect(await app.db`select welcome_step as step from public.registrations where profile_id = ${ada.id}`).toEqual([{ step: "profile" }]);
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
    expect((await app.as(ada).get("/tickets")).data("routes/public/tickets").form.step).toBe("contact");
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
