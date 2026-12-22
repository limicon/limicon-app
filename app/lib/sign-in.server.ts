import { data, redirect } from "react-router";

import { emailCallbackUrl, returnPath } from "~/lib/sign-in-return";
import type { SupabaseClient } from "~/lib/supabase.server";
import { normalizeEmail } from "~/lib/validation";

/**
 * Starts signing in or creating an account, from the sign-in page or registration's first step:
 * emails a one-time link, or goes to Google. Either proves the address is theirs before anything
 * saved under it shows, and both come back to /auth/callback.
 */
export async function startSignIn(request: Request, form: FormData, supabase: SupabaseClient) {
  if (form.get("intent") === "google") {
    const result = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: new URL("/auth/callback", request.url).toString() },
    });
    if (result.error || !result.data.url) {
      return data({ error: "Google sign-in isn't available right now.", sentTo: null }, { status: 503 });
    }
    throw redirect(result.data.url);
  }

  const email = normalizeEmail(form.get("email"));
  if (!email) {
    return data({ error: "Enter a valid email address.", sentTo: null }, { status: 400 });
  }
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: emailCallbackUrl(request.url, returnPath(request.headers.get("Cookie"))) },
  });
  if (error) {
    return data(
      { error: "We couldn't send the link. Wait a minute and try again.", sentTo: null },
      { status: 502 },
    );
  }
  return data({ error: null, sentTo: email });
}
