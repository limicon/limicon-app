import { data, redirect } from "react-router";

import type { SupabaseClient } from "~/lib/supabase.server";
import { normalizeEmail } from "~/lib/validation";

/**
 * Starts signing in or creating an account, from the sign-in page or registration's first step:
 * emails a one-time link, or goes to Google. Either proves the address is theirs before anything
 * saved under it shows, and both come back to /auth/callback.
 */
export async function startSignIn(request: Request, form: FormData, supabase: SupabaseClient) {
  // Supabase sends people back here after Google or the email link, with a one-time code.
  const callbackUrl = new URL("/auth/callback", request.url).toString();

  if (form.get("intent") === "google") {
    const result = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl },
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
    options: { emailRedirectTo: callbackUrl },
  });
  if (error) {
    return data(
      { error: "We couldn't send the link. Wait a minute and try again.", sentTo: null },
      { status: 502 },
    );
  }
  return data({ error: null, sentTo: email });
}
