import { redirect } from "react-router";

import type { RequestServices } from "~/context";
import { markUnconnectedRefunded } from "~/lib/admin.server";

/** The Overview's one button: Mark refunded, on a payment without a ticket. Money needs the `orders` privilege. */
export async function overviewAction(services: RequestServices, request: Request) {
  if (!(await services.privileges()).has("orders")) {
    throw new Response("Your admin role doesn't include orders. Ask an admin who manages roles.", { status: 403 });
  }
  const orderId = Number((await request.formData()).get("refunded"));
  if (Number.isSafeInteger(orderId) && orderId > 0) await markUnconnectedRefunded(services.db(), orderId);
  return redirect(new URL(request.url).pathname);
}
