import { data, redirect } from "react-router";

import type { RequestServices } from "~/context";
import { clearCodeAttempts, hash, mayAttempt, visitorIp } from "~/lib/attempt-limits.server";
import { claimOnSignIn, guestCookie, readGuestCookie } from "~/lib/guest-registration.server";
import type { Db } from "~/lib/db.server";
import { landingPath } from "~/lib/membership";
import { describeError } from "~/lib/log-error";
import { getMembership } from "~/lib/membership.server";
import { allowedReturn, CLEAR_RETURN_COOKIES, emailCallbackUrl, returnPath } from "~/lib/sign-in-return";
import { ARRIVED } from "~/lib/tunnel";
import { normalizeEmail } from "~/lib/validation";

/**
 * Starts signing in or creating an account, from the sign-in page or registration's first step:
 * emails a one-time link, or goes to Google. Either proves the address is theirs before anything
 * saved under it shows, and both come back to /auth/callback. Limicon's own pages pass `count`, for
 * statistics on how often it works (docs/feature-analytics.md).
 */
export async function startSignIn(request: Request, form: FormData, services: RequestServices, { count }: { count: boolean }) {
  const { supabase } = services;
  const track = count ? services.track : null;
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
  if (!(await mayAttempt(services.db(), "sign-in-email", { email, ip: visitorIp(request) }))) {
    track?.("sign_in_requested", { method: "email", ok: false });
    return data(
      { error: "We've sent as many sign-in emails as we can for now. Use the newest one in your inbox, or try again in an hour.", sentTo: null },
      { status: 429 },
    );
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
  return data({ error: null, sentTo: email }, { headers: { "Set-Cookie": askedCookie(await hash(email)) } });
}

/** Remembers for an hour, as long as the emailed link works, which address this browser asked to sign in with, as a hash. */
const ASKED_COOKIE = "sign_in_asked";
const askedCookie = (value: string) => `${ASKED_COOKIE}=${value}; Path=/; Max-Age=${value ? 3600 : 0}; HttpOnly; Secure; SameSite=Lax`;

/**
 * What to ask before an emailed link signs this browser in, or null to go straight ahead: this
 * browser asked for it. Elsewhere, such as another browser on the same device, the person sees whose
 * account it opens first, so someone sent another person's link doesn't end up in their account
 * without knowing. A spent or made-up link belongs to nobody, and goes ahead to be refused. If the
 * account can't be looked up, it still asks, without a name.
 */
export async function confirmLink(request: Request, sql: Db, tokenHash: string): Promise<{ email: string | null } | null> {
  let account: { email: string } | undefined;
  try {
    [account] = await sql<{ email: string }[]>`
      select u.email from auth.one_time_tokens t join auth.users u on u.id = t.user_id where t.token_hash = ${tokenHash} limit 1
    `;
  } catch (error) {
    console.error({ message: "Looking up a sign-in link's account failed", error: describeError(error) });
    return { email: null };
  }
  if (!account) return null;
  const cookies = (request.headers.get("Cookie") ?? "").split(";").map((part) => part.trim());
  const asked = cookies.includes(`${ASKED_COOKIE}=${await hash(account.email.toLowerCase())}`);
  return asked ? null : { email: account.email };
}

/**
 * Signs in with the code from the sign-in email, for the app on a phone, whose sign-in the email's
 * link can't reach: iPhones open links in Safari. Answers the form again when the code is wrong, and
 * after too many wrong ones takes none for a while. Supabase's Email OTP Length sets how many digits
 * a code has (docs/config-supabase.md → Sign-in email).
 */
export async function signInWithCode(request: Request, form: FormData, services: RequestServices) {
  const email = normalizeEmail(form.get("email"));
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  const wrong = () => {
    services.track("sign_in_failed", { reason: "rejected" });
    return data({ error: "That code didn't work. Check the newest email from us, or start again for a new one.", sentTo: email }, { status: 400 });
  };
  if (!email || !/^\d{6,8}$/.test(token)) return wrong();
  if (!(await mayAttempt(services.db(), "sign-in-code", { email, ip: visitorIp(request) }))) {
    services.track("sign_in_failed", { reason: "rejected" });
    return data({ error: "That's too many wrong codes. Open the link in the newest email from us instead, or try again in an hour.", sentTo: email }, { status: 429 });
  }
  const { data: signedIn, error } = await services.supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !signedIn.user) return wrong();
  await clearCodeAttempts(services.db(), email);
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
  for (const cookie of [...CLEAR_RETURN_COOKIES, askedCookie("")]) headers.append("Set-Cookie", cookie);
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
