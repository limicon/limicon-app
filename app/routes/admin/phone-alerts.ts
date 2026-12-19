import { data } from "react-router";

import { servicesContext } from "~/context";
import { keepDevice, removeDevice, saveDevice, sendTestAlert } from "~/lib/phone-alerts.server";
import { readPushTarget } from "~/lib/web-push.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/phone-alerts";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

/** Turns Discussions' phone alerts on or off for the browser asking, says whether they're on, or sends it a test. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { userId, sessionId } = services.viewer!;
  const secret = services.settings.pushKey;
  if (!secret || !sessionId) throw data("Phone alerts aren't set up", { status: 503 });
  const db = services.db();
  const form = await request.formData();
  const endpoint = String(form.get("endpoint") ?? "");
  switch (form.get("intent")) {
    case "on": {
      const target = readPushTarget({ endpoint, p256dh: form.get("p256dh"), auth: form.get("auth") });
      if (!target) return Response.json({ on: false }, { status: 400 });
      await saveDevice(db, { userId, sessionId }, target);
      return Response.json({ on: true });
    }
    case "check":
      return Response.json({ on: await keepDevice(db, { userId, sessionId }, endpoint) });
    case "off":
      await removeDevice(db, userId, endpoint);
      return Response.json({ on: false });
    case "test": {
      const result = await sendTestAlert(db, userId, endpoint, secret);
      return Response.json({ on: result !== "gone", sent: result === "sent" });
    }
    default:
      throw data("Unknown action", { status: 400 });
  }
}
