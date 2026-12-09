import { data, redirect } from "react-router";

import { SignInForm } from "~/components/sign-in-form";
import { servicesContext } from "~/context";
import { liminalReturnPath, RETURN_COOKIE } from "~/lib/liminal";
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
  const next = liminalReturnPath(new URL(request.url).searchParams.get("next")) ?? "/liminal";
  if (viewer) throw redirect(next);
  return data(
    { googleEnabled: settings.googleSignInEnabled },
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
      <p className="mt-4">
        Liminal Calendar shares its accounts with Limicon, so if you have a Limicon account, use the same email here. Anyone can join to RSVP.
      </p>
      <SignInForm googleEnabled={loaderData.googleEnabled} error={actionData?.error ?? null} submitLabel="Email me a sign-in link" />
    </main>
  );
}
