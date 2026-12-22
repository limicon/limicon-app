import { redirect } from "react-router";

import { servicesContext, type RequestServices } from "~/context";
import { joinPath, joinReturnCookie, readJoinReturnCookie } from "~/lib/attendance";
import { readReturnCookie, RETURN_COOKIE } from "~/lib/liminal";
import { landingPath } from "~/lib/membership";
import { getMembership } from "~/lib/membership.server";
import type { Route } from "./+types/auth-callback";

/**
 * Where sign-in returns. Two kinds of link arrive here:
 *
 * - `?code=`: Google sign-in, and email links built from Supabase's default templates. The code
 *   is a PKCE code, so it works only in the browser that asked for it.
 * - `?token_hash=&type=email`: email links built from the repo's template
 *   (`supabase/templates/sign-in.html`). Verified on the server, so they work in any browser.
 *
 * A token hash is spent only by the form post, never by opening the link. Mail scanners such as
 * Microsoft Defender's Safe Links fetch every link in an email with a plain GET before the
 * recipient clicks it, and a GET that verified the token would leave the recipient an
 * `otp_expired` link. The GET renders a page whose script posts the token back at once; scanners
 * that only fetch the page don't run it.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const params = new URL(request.url).searchParams;

  const tokenHash = params.get("token_hash");
  if (tokenHash && params.get("type") === "email") {
    return { tokenHash, nonce: services.nonce };
  }

  const code = params.get("code");
  if (!code) throw redirect("/sign-in?error=link");
  const { data, error } = await services.supabase.auth.exchangeCodeForSession(code);
  if (error) throw redirect("/sign-in?error=link");
  throw await afterSignIn(request, services, data.user.id);
}

/** Verifies the token hash, which signs the browser in through the session cookies it sets. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const tokenHash = form.get("token_hash");
  if (typeof tokenHash !== "string" || !tokenHash) throw redirect("/sign-in?error=link", 303);

  const { data, error } = await services.supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  if (error || !data.user) throw redirect("/sign-in?error=link", 303);
  throw await afterSignIn(request, services, data.user.id);
}

/**
 * The redirect for someone who just signed in: back to what they were doing in this browser, else
 * members into the Members area and everyone else to registration. 303, so that after a form post
 * the browser follows with a GET.
 */
async function afterSignIn(request: Request, services: RequestServices, userId: string) {
  const cookies = request.headers.get("Cookie");

  // Someone who signed in on Liminal Calendar goes back there, to the page they started from.
  const liminal = readReturnCookie(cookies);
  if (liminal) {
    return redirect(liminal, {
      status: 303,
      headers: { "Set-Cookie": `${RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` },
    });
  }

  // Someone who followed a session's Join link signed out goes on to it.
  const join = readJoinReturnCookie(cookies);
  if (join) return redirect(joinPath(join), { status: 303, headers: { "Set-Cookie": joinReturnCookie(null) } });

  // The request began signed out, so look up the new session's membership directly.
  const { status } = await getMembership(services.db(), userId);
  return redirect(landingPath(status), 303);
}

// The page holds a one-time token, so nothing between here and the browser may keep a copy.
export function headers(): HeadersInit {
  return { "Cache-Control": "no-store" };
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Signing in · Limicon" }];
}

export default function AuthCallback({ loaderData }: Route.ComponentProps) {
  return (
    <main className="mx-auto max-w-md p-4 pt-16 text-center">
      <h1 className="text-2xl font-semibold">Signing you in…</h1>
      {/* A plain form, so it posts before the app's scripts load. The button is there in case
          the script doesn't run. */}
      <form id="verify" method="post" action="/auth/callback" className="mt-6">
        <input type="hidden" name="token_hash" value={loaderData.tokenHash} />
        <button
          type="submit"
          className="rounded bg-gray-900 px-4 py-2 text-white dark:bg-gray-100 dark:text-gray-900"
        >
          Continue
        </button>
      </form>
      <script
        nonce={loaderData.nonce}
        dangerouslySetInnerHTML={{ __html: `document.getElementById("verify").submit();` }}
      />
    </main>
  );
}
