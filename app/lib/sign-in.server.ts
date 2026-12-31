import { data, redirect } from "react-router";

import type { RequestServices } from "~/context";
import { claimOnSignIn, guestCookie, readGuestCookie } from "~/lib/guest-registration.server";
import { landingPath } from "~/lib/membership";
import { getMembership } from "~/lib/membership.server";
import { allowedReturn, CLEAR_RETURN_COOKIES, emailCallbackUrl, returnPath } from "~/lib/sign-in-return";
import type { SupabaseClient } from "~/lib/supabase.server";
import { ARRIVED } from "~/lib/tunnel";
import { normalizeEmail } from "~/lib/validation";

/**
 * Starts signing in or creating an account, from the sign-in page or registration's first step:
 * emails a one-time link, or goes to Google. Either proves the address is theirs before anything
 * saved under it shows, and both come back to /auth/callback. Limicon's own pages pass `track`, to
 * count how often it works (docs/feature-analytics.md).
 */
export async function startSignIn(request: Request, form: FormData, supabase: SupabaseClient, track?: RequestServices["track"]) {
  if (form.get("intent") === "google") {
    const result = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: new URL("/auth/callback", request.url).toString() },
    });
    track?.("sign_in_requested", { method: "google", ok: !result.error && Boolean(result.data.url) });
    if (result.error || !result.data.url) {
      return data({ error: "Google sign-in isn't available right now.", sentTo: null }, { status: 503 });
    }
    throw redirect(result.data.url);
  }

  const email = normalizeEmail(form.get("email"));
  if (!email) {
    track?.("sign_in_requested", { method: "email", ok: false });
    return data({ error: "Enter a valid email address.", sentTo: null }, { status: 400 });
  }
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: emailCallbackUrl(request.url, returnPath(request.headers.get("Cookie"))) },
  });
  track?.("sign_in_requested", { method: "email", ok: !error });
  if (error) {
    return data(
      { error: "We couldn't send the link. Wait a minute and try again.", sentTo: null },
      { status: 502 },
    );
  }
  return data({ error: null, sentTo: email });
}

/**
 * Signs in with the code from the sign-in email, for the app on a phone, whose sign-in the email's
 * link can't reach: iPhones open links in Safari. Answers the form again when the code is wrong.
 */
export async function signInWithCode(request: Request, form: FormData, services: RequestServices) {
  const email = normalizeEmail(form.get("email"));
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  const wrong = () => {
    services.track("sign_in_failed", { reason: "rejected" });
    return data({ error: "That code didn't work. Check the newest email from us, or start again for a new one.", sentTo: email }, { status: 400 });
  };
  if (!email || !/^\d{6}$/.test(token)) return wrong();
  const { data: signedIn, error } = await services.supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !signedIn.user) return wrong();
  throw await afterSignIn(request, services, signedIn.user.id, null);
}

/**
 * The redirect for someone who just signed in: on to the link's `next` or the page this browser's
 * cookies remember, else members into the Members area and everyone else to registration. Someone
 * verifying the email they registered with gets their ticket first, and goes to the welcome. 303, so
 * that after a form post the browser follows with a GET.
 */
export async function afterSignIn(request: Request, services: RequestServices, userId: string, next: unknown) {
  services.track("signed_in", {}, { profileId: userId });
  const claim = await claimOnSignIn(services.db(), userId, readGuestCookie(request.headers.get("Cookie")));
  if (claim === "has-ticket") console.warn("Paid order for someone who already holds a ticket", userId);
  const returnTo = claim ? { ticket: ARRIVED, "has-ticket": "/tickets?paid=again", saved: "/tickets" }[claim] : allowedReturn(next) ?? returnPath(request.headers.get("Cookie"));
  // The request began signed out, so look up the new session's membership directly.
  const to = returnTo ?? landingPath((await getMembership(services.db(), userId)).status);
  const headers = new Headers();
  for (const cookie of CLEAR_RETURN_COOKIES) headers.append("Set-Cookie", cookie);
  if (claim) headers.append("Set-Cookie", guestCookie(null));
  return redirect(to, { status: 303, headers });
}

/**
 * Whether a session began with a password, by its token's `amr` claim. Limicon signs people in by
 * emailed link or Google only, so such a session isn't accepted: Supabase Auth lets anyone start an
 * account for any address with a password of their own, which still works once its owner confirms it.
 */
export function signedInByPassword(claims: { amr?: unknown }): boolean {
  if (!Array.isArray(claims.amr)) return false;
  return claims.amr.some((entry) => (typeof entry === "string" ? entry : (entry as { method?: unknown } | null)?.method) === "password");
}
