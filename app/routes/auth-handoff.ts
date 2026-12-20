import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { liminalReturnPath } from "~/lib/liminal";
import { onLiminalOrigin, readCookie, STATE_COOKIE } from "~/lib/liminal-handoff";
import { consumeHandoff, signInAs } from "~/lib/liminal-handoff.server";
import type { Route } from "./+types/auth-handoff";

/**
 * Step 3 of one-click sign-in, on Liminal Calendar's address: uses up the one-time code, checks it
 * belongs to this browser, and signs that account in here (app/lib/liminal-handoff.ts).
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { settings } = services;
  const query = new URL(request.url).searchParams;
  const next = liminalReturnPath(query.get("next")) ?? "/liminal";
  const clearState = { "Set-Cookie": `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` };
  if (!settings.supabaseSecretKey || !onLiminalOrigin(request.url, settings.liminalUrl, settings.appUrl)) throw redirect(next);

  const email = await consumeHandoff(services.db(), query.get("code"), readCookie(request.headers.get("Cookie"), STATE_COOKIE));
  const signedIn =
    email !== null &&
    (await signInAs(services.supabase, { url: settings.supabaseUrl, secretKey: settings.supabaseSecretKey }, email));
  if (!signedIn) throw redirect(`/liminal/sign-in?handoff=failed&next=${encodeURIComponent(next)}`, { headers: clearState });
  throw redirect(next, { headers: clearState });
}
