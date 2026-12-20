import { data, redirect } from "react-router";

import { SignInForm } from "~/components/sign-in-form";
import { servicesContext } from "~/context";
import { liminalReturnPath, RETURN_COOKIE } from "~/lib/liminal";
import { onLiminalOrigin } from "~/lib/liminal-handoff";
import { startSignIn } from "~/lib/sign-in.server";
import type { Route } from "./+types/sign-in";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Sign in · Liminal Calendar" }];
}

/**
 * Signing in to Liminal Calendar, with the same accounts as Limicon (LIM-9). A cookie remembers
 * the page to come back to, since the sign-in link returns through /auth/callback.
 */
export async function loader({ request, context }: Route.LoaderArgs) {
  const { viewer, settings } = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  const next = liminalReturnPath(query.get("next")) ?? "/liminal";
  if (viewer) throw redirect(next);
  // On liminalcalendar.com, someone signed in on Limicon can carry that sign-in over (LIM-10a).
  const oneClick = Boolean(settings.supabaseSecretKey) && onLiminalOrigin(request.url, settings.liminalUrl, settings.appUrl);
  return data(
    {
      googleEnabled: settings.googleSignInEnabled,
      oneClickHref: oneClick ? `/liminal/handoff/start?next=${encodeURIComponent(next)}` : null,
      handoff: query.get("handoff"),
    },
    { headers: { "Set-Cookie": `${RETURN_COOKIE}=${encodeURIComponent(next)}; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax` } },
  );
}

export async function action({ request, context }: Route.ActionArgs) {
  return startSignIn(request, await request.formData(), context.get(servicesContext).supabase);
}

export default function LiminalSignIn({ loaderData, actionData }: Route.ComponentProps) {
  if (actionData?.sentTo) {
    return (
      <main className="mx-auto max-w-md px-4 pt-16">
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="mt-4">
          We sent a sign-in link to <strong>{actionData.sentTo}</strong>. Open it in this browser, on this device, to finish signing in.
        </p>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-md px-4 pt-16 pb-16">
      <h1 className="text-2xl font-semibold">Sign in or create an account</h1>
      {loaderData.handoff === "signed-out" && (
        <p role="status" className="mt-4">
          You aren't signed in on Limicon in this browser, so sign in with your email or Google below instead.
        </p>
      )}
      {loaderData.handoff === "failed" && (
        <p role="alert" className="mt-4 text-red-700 dark:text-red-400">
          That didn't work. Try the button again, or sign in with your email or Google below.
        </p>
      )}
      {loaderData.oneClickHref && (
        <div className="mt-6">
          <a
            href={loaderData.oneClickHref}
            className="block rounded-lg bg-[#3E2A57] px-5 py-3 text-center font-semibold text-white hover:bg-[#2E1F41] dark:bg-[#E4D6F3] dark:text-[#3E2A57]"
          >
            Continue with your Limicon account
          </a>
          <p className="mt-2 text-sm opacity-80">One click if you're already signed in on Limicon in this browser.</p>
        </div>
      )}
      <div className="mt-4 rounded-lg border border-[#CBB9DD] bg-white p-4 dark:border-[#4A3A58] dark:bg-[#211829]">
        <p className="font-semibold">Have a Limicon account? Use the same sign-in here.</p>
        <p className="mt-1">
          Liminal Calendar runs on Limicon's accounts. Enter the email you use for Limicon, or choose Google if that's how you sign in there.
        </p>
        <p className="mt-2">
          New here? Signing in with your email creates your account. It's a Limicon account, the same one you'd make on Limicon's website, so
          it works on both. Anyone can join to RSVP.
        </p>
      </div>
      <SignInForm googleEnabled={loaderData.googleEnabled} error={actionData?.error ?? null} submitLabel="Email me a sign-in link" />
    </main>
  );
}
