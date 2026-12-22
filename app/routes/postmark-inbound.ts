import { servicesContext } from "~/context";
import type { Db } from "~/lib/db.server";
import { checkBasicAuth, parseInbound, type InboundPayload } from "~/lib/inbox";
import { receiveInbound } from "~/lib/inbox.server";
import type { Route } from "./+types/postmark-inbound";

/**
 * Postmark's inbound webhook (docs/config-postmark.md → Inbound): files email sent to the team
 * inbox's reply address into its thread. Only posts with the webhook's password count. Postmark
 * retries anything but a 200, so mail without a usable sender is answered 200 and dropped.
 */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const secret = services.settings.postmarkInboundSecret;
  if (!secret) return new Response("Inbound mail not set up", { status: 503 });
  if (!checkBasicAuth(request.headers.get("Authorization"), secret)) {
    return new Response("Unauthorized", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="postmark"' } });
  }
  let payload: InboundPayload;
  try {
    payload = (await request.json()) as InboundPayload;
  } catch {
    return new Response("Not JSON", { status: 400 });
  }
  const email = parseInbound(payload);
  if (!email) {
    console.warn("Inbound email without a usable sender", payload.MessageID);
    return new Response("ok");
  }
  // All or nothing, so a failed delivery leaves no empty thread for each of Postmark's retries.
  await services.db().begin((tx) => receiveInbound(tx as unknown as Db, email));
  return new Response("ok");
}

export function loader() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
