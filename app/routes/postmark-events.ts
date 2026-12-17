import { servicesContext } from "~/context";
import { readTracking, type TrackingPayload } from "~/lib/email-tracking";
import { recordTracking } from "~/lib/email-tracking.server";
import { checkBasicAuth } from "~/lib/inbox";
import type { Route } from "./+types/postmark-events";

/**
 * Postmark's tracking webhooks (docs/config-postmark.md → Tracking): deliveries, opens, clicks,
 * bounces, spam complaints and unsubscribes for the emails campaigns and automations send. Only
 * posts with the webhook's password count. Postmark retries anything but a 2xx, so a post the app
 * doesn't use is answered 200 and dropped.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const secret = services.settings.postmarkWebhookSecret;
  if (!secret) return new Response("Tracking not set up", { status: 503 });
  if (!checkBasicAuth(request.headers.get("Authorization"), secret)) {
    return new Response("Unauthorized", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="postmark"' } });
  }
  let payload: TrackingPayload;
  try {
    payload = (await request.json()) as TrackingPayload;
  } catch {
    return new Response("Not JSON", { status: 400 });
  }
  const update = readTracking(payload);
  if (update) await recordTracking(services.db(), update);
  return new Response("ok");
}

export function loader() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
