import { afterEach, describe, expect, test, vi } from "vitest";

import { createCheckoutSession, formEncode, verifyWebhook } from "./stripe.server";

async function sign(payload: string, secret: string, t: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

describe("verifyWebhook", () => {
  const secret = "whsec_test";
  const payload = '{"type":"checkout.session.completed"}';
  const now = 1_800_000_000;

  test("accepts Stripe's signature and refuses a wrong, missing or stale one", async () => {
    const v1 = await sign(payload, secret, now);
    expect(await verifyWebhook(payload, `t=${now},v1=${v1}`, secret, now + 10)).toBe(true);
    expect(await verifyWebhook(payload, `t=${now},v0=abc,v1=${v1}`, secret, now)).toBe(true);
    expect(await verifyWebhook(`${payload} `, `t=${now},v1=${v1}`, secret, now)).toBe(false);
    expect(await verifyWebhook(payload, `t=${now},v1=${v1}`, "whsec_other", now)).toBe(false);
    expect(await verifyWebhook(payload, null, secret, now)).toBe(false);
    expect(await verifyWebhook(payload, `t=${now},v1=${v1}`, secret, now + 301)).toBe(false);
  });
});

describe("createCheckoutSession", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("asks Stripe for one ticket at the app's amount, tied to the order", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" })));
    vi.stubGlobal("fetch", fetch);
    const session = await createCheckoutSession("sk_test_x", {
      orderId: 42,
      amountCents: 5000,
      description: "Limicon 2027 ticket: Standard",
      email: "ada@example.org",
      successUrl: "https://app.example/tickets?session={CHECKOUT_SESSION_ID}",
      cancelUrl: "https://app.example/tickets?cancelled=1",
    });
    expect(session.url).toContain("checkout.stripe.com");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk_test_x");
    const body = new URLSearchParams(init.body as string);
    expect(body.get("line_items[0][price_data][unit_amount]")).toBe("5000");
    expect(body.get("line_items[0][price_data][currency]")).toBe("usd");
    expect(body.get("client_reference_id")).toBe("42");
    expect(body.get("success_url")).toBe("https://app.example/tickets?session={CHECKOUT_SESSION_ID}");
    expect(body.has("expires_at")).toBe(false);
  });

  test("sends when the page closes as Stripe's whole seconds", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "cs_test_1" })));
    vi.stubGlobal("fetch", fetch);
    await createCheckoutSession("sk_test_x", {
      orderId: 1, amountCents: 100, description: "x", email: null, successUrl: "https://a", cancelUrl: "https://a", expiresAt: new Date(1_800_000_000_900),
    });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URLSearchParams(init.body as string).get("expires_at")).toBe("1800000000");
  });

  test("reports Stripe's error", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: { message: "Invalid API Key" } }), { status: 401 }));
    await expect(
      createCheckoutSession("sk_test_bad", { orderId: 1, amountCents: 100, description: "x", email: null, successUrl: "https://a", cancelUrl: "https://a" }),
    ).rejects.toThrow(/401: Invalid API Key/);
  });
});

test("formEncode nests keys the way Stripe reads them", () => {
  expect(formEncode({ a: 1, b: { c: "x y", d: undefined }, e: { 0: { f: true } } })).toEqual(["a=1", "b%5Bc%5D=x%20y", "e%5B0%5D%5Bf%5D=true"]);
});
