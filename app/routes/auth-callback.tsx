import { redirect } from "react-router";

import { servicesContext, type RequestServices } from "~/context";
import { landingPath } from "~/lib/membership";
import { getMembership } from "~/lib/membership.server";
import { allowedReturn, CLEAR_RETURN_COOKIES, returnPath } from "~/lib/sign-in-return";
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
 *
 * Email links also carry `next`, the page to go on to, since they may be opened in a browser
 * without the cookies that remember it. `allowedReturn` checks it where it's used.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const params = new URL(request.url).searchParams;

  const tokenHash = params.get("token_hash");
  if (tokenHash && params.get("type") === "email") {
    return { tokenHash, next: allowedReturn(params.get("next")), nonce: services.nonce };
  }

  const code = params.get("code");
  if (!code) {
    services.track("sign_in_failed", { reason: "no_code" });
    throw redirect("/sign-in?error=link");
  }
  const { data, error } = await services.supabase.auth.exchangeCodeForSession(code);
  if (error) {
    services.track("sign_in_failed", { reason: "rejected" });
    throw redirect("/sign-in?error=link");
  }
  throw await afterSignIn(request, services, data.user.id, params.get("next"));
}

/** Verifies the token hash, which signs the browser in through the session cookies it sets. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const tokenHash = form.get("token_hash");
  if (typeof tokenHash !== "string" || !tokenHash) {
    services.track("sign_in_failed", { reason: "no_code" });
    throw redirect("/sign-in?error=link", 303);
  }

  const { data, error } = await services.supabase.auth.verifyOtp({ token_hash: tokenHash, type: "email" });
  if (error || !data.user) {
    services.track("sign_in_failed", { reason: "rejected" });
    throw redirect("/sign-in?error=link", 303);
  }
  throw await afterSignIn(request, services, data.user.id, form.get("next"));
}

/**
 * The redirect for someone who just signed in: on to the link's `next` or the page this browser's
 * cookies remember, else members into the Members area and everyone else to registration. 303, so
 * that after a form post the browser follows with a GET.
 */
async function afterSignIn(request: Request, services: RequestServices, userId: string, next: unknown) {
  services.track("signed_in", {}, { profileId: userId });
  const returnTo = allowedReturn(next) ?? returnPath(request.headers.get("Cookie"));
  // The request began signed out, so look up the new session's membership directly.
  const to = returnTo ?? landingPath((await getMembership(services.db(), userId)).status);
  const headers = new Headers();
  for (const cookie of CLEAR_RETURN_COOKIES) headers.append("Set-Cookie", cookie);
  return redirect(to, { status: 303, headers });
}

// The page holds a one-time token, so nothing between here and the browser may keep a copy.
export function headers(): HeadersInit {
  return { "Cache-Control": "no-store" };
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Signing in · Limicon" }];
}

// Posts the form and hides its button: a click while the post is under way would send the token
// twice, and the second, already spent, would show a sign-in error.
const SUBMIT_SCRIPT = `
var form = document.getElementById("verify");
form.querySelector("button").hidden = true;
form.submit();
`;

export default function AuthCallback({ loaderData }: Route.ComponentProps) {
  return (
    <main className="mx-auto max-w-md p-4 pt-16 text-center">
      <h1 className="text-2xl font-semibold">Signing you in…</h1>
      {/* A plain form, so it posts before the app's scripts load. The button shows only if the
          script doesn't run. */}
      <form id="verify" method="post" action="/auth/callback" className="mt-6">
        <input type="hidden" name="token_hash" value={loaderData.tokenHash} />
        <input type="hidden" name="next" value={loaderData.next ?? ""} />
        <button
          type="submit"
          // The script hides it before React takes over.
          suppressHydrationWarning
          className="rounded bg-gray-900 px-4 py-2 text-white dark:bg-gray-100 dark:text-gray-900"
        >
          Continue
        </button>
      </form>
      <script nonce={loaderData.nonce} dangerouslySetInnerHTML={{ __html: SUBMIT_SCRIPT }} />
    </main>
  );
}
