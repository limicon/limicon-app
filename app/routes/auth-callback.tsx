import { redirect } from "react-router";

import { servicesContext } from "~/context";
import { joinPath, joinReturnCookie, readJoinReturnCookie } from "~/lib/attendance";
import { readReturnCookie, RETURN_COOKIE } from "~/lib/liminal";
import { landingPath } from "~/lib/membership";
import { getMembership } from "~/lib/membership.server";
import type { Route } from "./+types/auth-callback";

/**
 * Where Google and email sign-in links return. Trades the one-time code for a session, which
 * the root middleware writes into cookies, then sends members into the Members area and
 * everyone else to registration.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const code = new URL(request.url).searchParams.get("code");
  if (!code) throw redirect("/sign-in?error=link");

  const services = context.get(servicesContext);
  const { data, error } = await services.supabase.auth.exchangeCodeForSession(code);
  if (error) throw redirect("/sign-in?error=link");

  // Someone who signed in on Liminal Calendar goes back there, to the page they started from.
  const liminal = readReturnCookie(request.headers.get("Cookie"));
  if (liminal) throw redirect(liminal, { headers: { "Set-Cookie": `${RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });

  // Someone who followed a session's Join link signed out goes on to it.
  const join = readJoinReturnCookie(request.headers.get("Cookie"));
  if (join) throw redirect(joinPath(join), { headers: { "Set-Cookie": joinReturnCookie(null) } });

  // The request began signed out, so look up the new session's membership directly.
  const { status } = await getMembership(services.db(), data.user.id);
  throw redirect(landingPath(status));
}
