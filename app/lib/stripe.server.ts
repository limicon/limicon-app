/**
 * The few Stripe API calls checkout needs (REG-6), over `fetch` so they run in the Worker:
 * creating a Checkout Session for an amount the app works out, reading one back, closing one, and
 * checking a webhook's signature. Stripe sees only the total and a line describing the ticket; tiers and
 * prices live in the app.
 */

const API = "https://api.stripe.com/v1";

export class StripeError extends Error {
  /** Stripe's HTTP status, when it answered. */
  constructor(message: string, readonly status: number | null = null) {
    super(message);
  }
}

/** Stripe's form encoding, with nested keys such as `line_items[0][price_data][currency]`. */
export function formEncode(params: Record<string, unknown>, prefix = ""): string[] {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object") {
      parts.push(...formEncode(value as Record<string, unknown>, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts;
}

async function call<T>(secretKey: string, method: "GET" | "POST", path: string, params?: Record<string, unknown>): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${secretKey}` };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  const response = await fetch(`${API}${path}`, {
    method,
    headers,
    body: method === "POST" && params ? formEncode(params).join("&") : undefined,
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) throw new StripeError(`Stripe ${response.status}: ${body.error?.message ?? "no message"}`, response.status);
  return body;
}

export type CheckoutSession = {
  id: string;
  url: string | null;
  status: "open" | "complete" | "expired";
  payment_status: "paid" | "unpaid" | "no_payment_required";
  amount_total: number | null;
  client_reference_id: string | null;
  metadata: Record<string, string> | null;
  /** What the payer typed on Stripe's page, once they've paid. */
  customer_details?: { email: string | null } | null;
};

/**
 * A hosted Checkout page for one ticket at `amountCents` (USD). `orderId` ties it back to the
 * order. Without an `email`, Stripe asks for one, for its receipt. It closes at `expiresAt`, at least 30 minutes away, or after Stripe's usual 24 hours.
 */
export function createCheckoutSession(
  secretKey: string,
  args: { orderId: number; amountCents: number; description: string; email: string | null; successUrl: string; cancelUrl: string; expiresAt?: Date },
): Promise<CheckoutSession> {
  return call<CheckoutSession>(
    secretKey,
    "POST",
    "/checkout/sessions",
    {
      mode: "payment",
      client_reference_id: String(args.orderId),
      customer_email: args.email ?? undefined,
      metadata: { order_id: String(args.orderId) },
      payment_intent_data: { metadata: { order_id: String(args.orderId) } },
      line_items: { 0: { quantity: 1, price_data: { currency: "usd", unit_amount: args.amountCents, product_data: { name: args.description } } } },
      success_url: args.successUrl,
      cancel_url: args.cancelUrl,
      expires_at: args.expiresAt && Math.floor(args.expiresAt.getTime() / 1000),
    },
  );
}

export function retrieveCheckoutSession(secretKey: string, sessionId: string): Promise<CheckoutSession> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return Promise.reject(new StripeError("Not a Checkout Session id"));
  return call<CheckoutSession>(secretKey, "GET", `/checkout/sessions/${sessionId}`);
}

/** Closes an open Checkout page so it can't be paid. Stripe refuses when it's already paid or closed. */
export function expireCheckoutSession(secretKey: string, sessionId: string): Promise<CheckoutSession> {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return Promise.reject(new StripeError("Not a Checkout Session id"));
  return call<CheckoutSession>(secretKey, "POST", `/checkout/sessions/${sessionId}/expire`);
}

function hex(bytes: ArrayBuffer) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares two strings in time that doesn't depend on where they differ. */
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Checks a webhook's `Stripe-Signature` header against the raw body and the endpoint's signing
 * secret, refusing signatures more than five minutes old so a captured call can't be replayed.
 */
export async function verifyWebhook(payload: string, header: string | null, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isInteger(timestamp) || !signatures.length || Math.abs(nowSeconds - timestamp) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`)));
  return signatures.some((s) => sameText(s, expected));
}
