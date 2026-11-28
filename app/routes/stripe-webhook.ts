import { servicesContext } from "~/context";
import { completeCheckout } from "~/lib/checkout.server";
import { verifyWebhook, type CheckoutSession } from "~/lib/stripe.server";
import type { Route } from "./+types/stripe-webhook";

/** Events that mean a Checkout Session's payment has gone through. */
const PAID = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

/**
 * Stripe's webhook (REG-6): completes the order a paid Checkout Session was for, in case the
 * member never comes back to the site after paying. Only calls signed with the endpoint's
 * secret count, and a repeated event changes nothing.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const secret = services.settings.stripeWebhookSecret;
  if (!secret) return new Response("Webhook not set up", { status: 503 });
  const payload = await request.text();
  if (!(await verifyWebhook(payload, request.headers.get("Stripe-Signature"), secret))) {
    return new Response("Bad signature", { status: 400 });
  }
  const event = JSON.parse(payload) as { type: string; data: { object: CheckoutSession } };
  if (PAID.has(event.type)) {
    const result = await completeCheckout(services.db(), event.data.object);
    if (result === "has-ticket") console.warn("Paid order for someone who already holds a ticket", event.data.object.id);
  }
  return new Response("ok");
}

export function loader() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
