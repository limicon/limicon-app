import { describe, expect, test } from "vitest";

import { connectTestApp, type TestApp } from "../test/app";
import type { Person } from "../test/factories";

const { inApp } = connectTestApp();

const encoder = new TextEncoder();

/** Signs a body as Stripe does. */
async function sign(body: string, secret: string, at = Math.floor(Date.now() / 1000)) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${at}.${body}`)));
  return `t=${at},v1=${[...mac].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

describe("Stripe's webhook", () => {
  const SECRET = "whsec_test";

  /** Someone partway through paying $50 on the Stripe page `sessionId`. */
  async function buying(app: TestApp, sessionId = `cs_test_${crypto.randomUUID().replaceAll("-", "")}`) {
    app.env.STRIPE_WEBHOOK_SECRET = SECRET;
    const ada = await app.person({ first: "Ada" });
    const { id } = await app.edition();
    const [tier] = await app.db<{ id: string }[]>`insert into public.ticket_tiers (edition_id, name, price_cents) values (${id}, 'Standard', 5000) returning id`;
    const [order] = await app.db<{ id: string }[]>`
      insert into public.orders (edition_id, buyer_id, tier_id, status, amount_cents, stripe_checkout_session_id)
      values (${id}, ${ada.id}, ${tier!.id}, 'pending', 5000, ${sessionId}) returning id
    `;
    const session = {
      id: sessionId, status: "complete", payment_status: "paid", amount_total: 5000,
      client_reference_id: order!.id, metadata: { order_id: order!.id },
    };
    return { ada, orderId: order!.id, session };
  }
  const deliver = async (app: TestApp, object: object, { type = "checkout.session.completed", secret = SECRET, at = undefined as number | undefined } = {}) => {
    const body = JSON.stringify({ type, data: { object } });
    return app.visitor.post("/stripe/webhook", body, { headers: { "Stripe-Signature": await sign(body, secret, at) } });
  };
  const ticketsOf = async (app: TestApp, who: Person) => [...(await app.db`select status, amount_paid_cents as cents from public.tickets where profile_id = ${who.id}`)];

  test("gives a paid order's buyer one ticket, however many times Stripe delivers it", () => inApp(async (app) => {
    const { ada, orderId, session } = await buying(app);
    for (let i = 0; i < 3; i++) expect((await deliver(app, session)).status).toBe(200);
    expect(await ticketsOf(app, ada)).toEqual([{ status: "paid", cents: 5000 }]);
    expect(await app.db`select status from public.orders where id = ${orderId}`).toEqual([{ status: "paid" }]);
  }));

  test("records what was charged, and waits for a slow payment to clear", () => inApp(async (app) => {
    const { ada, session } = await buying(app);
    await deliver(app, { ...session, payment_status: "unpaid" });
    expect(await ticketsOf(app, ada)).toEqual([]);
    await deliver(app, { ...session, amount_total: 4500 }, { type: "checkout.session.async_payment_succeeded" });
    expect(await ticketsOf(app, ada)).toEqual([{ status: "paid", cents: 4500 }]);
  }));

  test("gives nothing for a forged, replayed or unsigned call, or another kind of event", () => inApp(async (app) => {
    const { ada, session } = await buying(app);
    expect((await deliver(app, session, { secret: "whsec_guess" })).status).toBe(400);
    expect((await deliver(app, session, { at: Math.floor(Date.now() / 1000) - 3600 })).status).toBe(400);
    expect((await app.visitor.post("/stripe/webhook", JSON.stringify({ type: "checkout.session.completed", data: { object: session } }))).status).toBe(400);
    expect((await deliver(app, session, { type: "checkout.session.expired" })).status).toBe(200);
    expect(await ticketsOf(app, ada)).toEqual([]);
  }));

  // The Stripe account belongs to another business too, whose payment links let the payer choose the reference.
  test("ignores a payment that names an order but came from another Stripe page", () => inApp(async (app) => {
    const { ada, orderId, session } = await buying(app);
    const elsewhere = { ...session, id: "cs_test_payment_link", amount_total: 100, metadata: {} };
    expect((await deliver(app, elsewhere)).status).toBe(200);
    expect(await ticketsOf(app, ada)).toEqual([]);
    expect(await app.db`select status from public.orders where id = ${orderId}`).toEqual([{ status: "pending" }]);
  }));

  test("leaves word of a payment from our own checkout that no order was waiting for", () => inApp(async (app) => {
    const { ada, session } = await buying(app);
    const { logged } = app;
    expect((await deliver(app, { ...session, id: "cs_test_replaced" })).status).toBe(200);
    expect(await ticketsOf(app, ada)).toEqual([]);
    expect(logged.flat()).toEqual(["Payment for an order that isn't waiting for it", "cs_test_replaced"]);
  }));

  test("keeps the ticket someone was given while they paid, and leaves the order for a refund", () => inApp(async (app) => {
    const { ada, orderId, session } = await buying(app);
    await app.ticket(ada, "comp");
    const { logged } = app;
    expect((await deliver(app, session)).status).toBe(200);
    expect(logged.flat()).toContain("Paid order for someone who already holds a ticket");
    expect((await ticketsOf(app, ada)).map((t) => t.status)).toEqual(["comp"]);
    expect(await app.db`select status from public.orders where id = ${orderId}`).toEqual([{ status: "pending" }]);
  }));

  test("doesn't give back a refunded ticket when Stripe repeats the event", () => inApp(async (app) => {
    const { ada, orderId, session } = await buying(app);
    await deliver(app, session);
    await app.db`update public.orders set status = 'refunded' where id = ${orderId}`;
    await app.db`update public.tickets set status = 'refunded' where order_id = ${orderId}`;
    expect((await deliver(app, session)).status).toBe(200);
    expect((await ticketsOf(app, ada)).map((t) => t.status)).toEqual(["refunded"]);
  }));
});

const basic = (password: string, user = "postmark") => ({ Authorization: `Basic ${btoa(`${user}:${password}`)}` });

test("each webhook answers 503 until its secret is set, refuses a wrong one, and takes only posts", () => inApp(async (app) => {
  const hooks = [
    ["/stripe/webhook", "STRIPE_WEBHOOK_SECRET", 400],
    ["/postmark/inbound", "POSTMARK_INBOUND_SECRET", 401],
    ["/postmark/events", "POSTMARK_WEBHOOK_SECRET", 401],
  ] as const;
  for (const [path, setting, refused] of hooks) {
    expect((await app.visitor.post(path, "{}", { headers: basic("") })).status, path).toBe(503);
    app.env[setting] = "right";
    for (const headers of [{}, basic("wrong"), basic("righ"), basic(""), { Authorization: "Basic %%%" }, { Authorization: `Basic ${btoa("right")}` }, { Authorization: "Bearer right" }]) {
      expect((await app.visitor.post(path, "{}", { headers: headers as Record<string, string> })).status, path).toBe(refused);
    }
    const got = await app.visitor.get(path);
    expect([got.status, got.headers.get("Allow")], path).toEqual([405, "POST"]);
  }
}));

describe("inbound email", () => {
  const receive = (app: TestApp, payload: object | string) => {
    app.env.POSTMARK_INBOUND_SECRET = "right";
    return app.visitor.post("/postmark/inbound", typeof payload === "string" ? payload : JSON.stringify(payload), { headers: basic("right") });
  };
  const threadsFrom = (app: TestApp, email: string) => app.db<{ id: string; subject: string; token: string; messages: string[] }[]>`
    select t.id, t.subject, t.reply_token as token, array(select body from public.inbox_messages m where m.thread_id = t.id order by m.created_at) as messages
    from public.inbox_threads t where correspondent_email = ${email}
  `;
  const from = () => `sender-${crypto.randomUUID()}@example.org`;

  test("starts a thread, and a reply carrying its token joins it; a repeated delivery adds nothing", () => inApp(async (app) => {
    const email = from();
    const first = { MessageID: crypto.randomUUID(), FromFull: { Email: email, Name: "Grace" }, Subject: "A question", TextBody: "When is it?" };
    expect((await receive(app, first)).status).toBe(200);
    expect((await receive(app, first)).status).toBe(200);
    const [thread] = await threadsFrom(app, email);
    expect(thread).toMatchObject({ subject: "A question", messages: ["When is it?"] });

    await receive(app, { ...first, MessageID: crypto.randomUUID(), MailboxHash: thread!.token, StrippedTextReply: "In March, I hear." });
    const threads = await threadsFrom(app, email);
    expect(threads.map((t) => t.messages)).toEqual([["When is it?", "In March, I hear."]]);
  }));

  test("a token that names no thread starts a new one", () => inApp(async (app) => {
    const email = from();
    await receive(app, { From: email, MailboxHash: crypto.randomUUID(), TextBody: "Hello" });
    expect((await threadsFrom(app, email)).map((t) => [t.subject, t.messages])).toEqual([["(no subject)", ["Hello"]]]);
  }));

  // Postgres stores no NUL characters, and Postmark sends an email again until it's taken.
  test("files an email with a NUL character in it", () => inApp(async (app) => {
    const email = from();
    expect((await receive(app, { FromFull: { Email: email, Name: "Gr\0ace" }, Subject: "A\0B", TextBody: "one\0two" })).status).toBe(200);
    expect((await threadsFrom(app, email)).map((t) => [t.subject, t.messages])).toEqual([["AB", ["onetwo"]]]);
  }));

  test("drops mail without a usable sender rather than have Postmark retry it, and refuses what isn't JSON", () => inApp(async (app) => {
    const { logged } = app;
    expect((await receive(app, { MessageID: "m-1", Subject: "Hi" })).status).toBe(200);
    expect(logged.flat()).toContain("Inbound email without a usable sender");
    expect((await receive(app, "not json")).status).toBe(400);
  }));
});

describe("email tracking", () => {
  const report = async (app: TestApp, payload: object | string) => {
    app.env.POSTMARK_WEBHOOK_SECRET = "right";
    const page = await app.visitor.post("/postmark/events", typeof payload === "string" ? payload : JSON.stringify(payload), { headers: basic("right") });
    return page.status;
  };
  const stopped = async (app: TestApp, email: string) => [...(await app.db`select stream, reason from public.email_unsubscribes where email = ${email} order by stream`)];
  const choices = async (app: TestApp, who: Person) =>
    (await app.db`select email_notifications as "all", 'update_post' = any(email_notify) as updates from public.profiles where id = ${who.id}`)[0];

  test("Postmark stopping a stream is kept, and turns off only that stream's Settings choice", () => inApp(async (app) => {
    const [ada, grace] = [await app.member(), await app.member()];
    await app.db`update public.profiles set email_notifications = true, email_notify = '{update_post}' where id in ${app.db([ada.id, grace.id])}`;
    const change = (stream: string, SuppressionReason: string) =>
      report(app, { RecordType: "SubscriptionChange", Recipient: ada.email.toUpperCase(), MessageStream: stream, SuppressSending: true, SuppressionReason });

    expect(await change("updates", "ManualSuppression")).toBe(200);
    expect(await choices(app, ada)).toEqual({ all: true, updates: false });
    expect(await change("notifications", "SpamComplaint")).toBe(200);
    expect(await choices(app, ada)).toEqual({ all: false, updates: false });
    expect(await stopped(app, ada.email)).toEqual([{ stream: "notifications", reason: "spam" }, { stream: "updates", reason: "unsubscribe" }]);
    expect(await choices(app, grace)).toEqual({ all: true, updates: true });
  }));

  test("the latest reason wins, and Postmark sending again clears that stream but turns no choice back on", () => inApp(async (app) => {
    const ada = await app.member();
    await app.db`update public.profiles set email_notifications = true where id = ${ada.id}`;
    const change = (fields: object) => report(app, { RecordType: "SubscriptionChange", Recipient: ada.email, MessageStream: "notifications", ...fields });
    await change({ SuppressSending: true, SuppressionReason: "HardBounce" });
    await change({ SuppressSending: true, SuppressionReason: "ManualSuppression" });
    expect(await stopped(app, ada.email)).toEqual([{ stream: "notifications", reason: "unsubscribe" }]);
    await change({ SuppressSending: false });
    expect(await stopped(app, ada.email)).toEqual([]);
    expect((await choices(app, ada))!.all).toBe(false);
  }));

  test("takes posts about emails it has no record of, and kinds it doesn't use; refuses what isn't JSON", () => inApp(async (app) => {
    expect(await report(app, { RecordType: "Open", MessageID: crypto.randomUUID() })).toBe(200);
    expect(await report(app, { RecordType: "SomethingNew" })).toBe(200);
    expect(await report(app, "<xml>")).toBe(400);
  }));

  test("counts an open or click on its email once, even when Postmark repeats it", () => inApp(async (app) => {
    const messageId = crypto.randomUUID();
    const [send] = await app.db<{ id: string }[]>`
      insert into public.email_sends (message_id, automation, email) values (${messageId}, 'session_reminder', 'someone@example.org') returning id
    `;
    const click = { RecordType: "Click", MessageID: messageId, OriginalLink: "https://limicon.org/a", ReceivedAt: "2026-12-01T10:00:00Z" };
    await report(app, click);
    await report(app, click);
    await report(app, { ...click, OriginalLink: "https://limicon.org/b" });
    await report(app, { RecordType: "Open", MessageID: messageId, ReceivedAt: "2026-12-01T09:59:00Z" });
    expect([...(await app.db`select kind, link from public.email_events where send_id = ${send!.id} order by at, link`)]).toEqual([
      { kind: "open", link: null },
      { kind: "click", link: "https://limicon.org/a" },
      { kind: "click", link: "https://limicon.org/b" },
    ]);
  }));
});
