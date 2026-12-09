import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { liminalReturnPath } from "~/lib/liminal";
import { newSecret, onLiminalOrigin, STATE_COOKIE } from "~/lib/liminal-handoff";
import type { Route } from "./+types/handoff-start";

/**
 * Step 1 of one-click sign-in, on Liminal Calendar's address: remembers this browser with a random
 * state, then asks Limicon's address who's signed in there (app/lib/liminal-handoff.ts).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const { settings } = context.get(servicesContext);
  const next = liminalReturnPath(new URL(request.url).searchParams.get("next")) ?? "/liminal";
  if (!settings.supabaseSecretKey || !onLiminalOrigin(request.url, settings.liminalUrl, settings.appUrl)) throw redirect(next);
  const state = newSecret();
  const target = new URL("/liminal/handoff", settings.appUrl);
  target.searchParams.set("state", state);
  target.searchParams.set("next", next);
  throw redirect(target.toString(), {
    headers: { "Set-Cookie": `${STATE_COOKIE}=${state}; Path=/; Max-Age=300; HttpOnly; Secure; SameSite=Lax` },
  });
}
