import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { liminalReturnPath } from "~/lib/liminal";
import { onAppOrigin, separateLiminalOrigin } from "~/lib/liminal-handoff";
import { createHandoff } from "~/lib/liminal-handoff.server";
import type { Route } from "./+types/handoff";

/**
 * Step 2 of one-click sign-in, on Limicon's address: for someone signed in here, makes a one-time
 * code tied to their browser's state and sends it back to Liminal Calendar's address. Anyone not
 * signed in here goes back to Liminal's sign-in page to use their email instead.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { settings } = services;
  const query = new URL(request.url).searchParams;
  const next = liminalReturnPath(query.get("next")) ?? "/liminal";
  const liminal = separateLiminalOrigin(settings.liminalUrl, settings.appUrl);
  // Codes only ever go to Liminal Calendar's own address, from Limicon's.
  if (!liminal || !settings.supabaseSecretKey || !onAppOrigin(request.url, settings.appUrl)) throw redirect(next);

  const membership = services.viewer ? await services.membership() : null;
  const code =
    services.viewer && membership?.status !== "deactivated"
      ? await createHandoff(services.db(), services.viewer.userId, query.get("state") ?? "")
      : null;
  const target = new URL(code ? "/auth/handoff" : "/liminal/sign-in", liminal);
  target.searchParams.set("next", next);
  if (code) target.searchParams.set("code", code);
  else target.searchParams.set("handoff", "signed-out");
  throw redirect(target.toString());
}
