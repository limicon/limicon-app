import { data, redirect } from "react-router";

import { SignInForm } from "~/components/sign-in-form";
import { servicesContext } from "~/context";
import { RETURN_COOKIE } from "~/lib/liminal";
import { landingPath } from "~/lib/membership";
import { startSignIn } from "~/lib/sign-in.server";
import type { Route } from "./+types/sign-in";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Sign in · Limicon" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { viewer, settings, membership } = context.get(servicesContext);
  if (viewer) throw redirect(landingPath((await membership()).status));
  const query = new URL(request.url).searchParams;
  // Signing in here lands in Limicon, even after starting to sign in on Liminal Calendar.
  return data(
    { googleEnabled: settings.googleSignInEnabled, linkFailed: query.has("error"), deactivated: query.has("deactivated") },
    { headers: { "Set-Cookie": `${RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } },
  );
}

export async function action({ request, context }: Route.ActionArgs) {
  return startSignIn(request, await request.formData(), context.get(servicesContext).supabase);
}

export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
  if (actionData?.sentTo) {
    return (
      <main className="mx-auto max-w-md p-4 pt-16">
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="mt-4">
          We sent a sign-in link to <strong>{actionData.sentTo}</strong>. Open it in this browser,
          on this device, to finish signing in.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md p-4 pt-16">
      <h1 className="text-2xl font-semibold">Sign in or create an account</h1>
      {loaderData.deactivated && (
        <p role="status" className="mt-4">
          Your account is deactivated, and you're signed out. The Organizing Team has kept its information. To
          reactivate it, email <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a>.
        </p>
      )}
      {loaderData.linkFailed && (
        <p role="alert" className="mt-4 text-red-700 dark:text-red-400">
          That sign-in link didn't work. Links expire after an hour and only work in the browser
          that asked for them. Request a new one below.
        </p>
      )}

      <SignInForm
        googleEnabled={loaderData.googleEnabled}
        error={actionData?.error ?? null}
        submitLabel="Email me a sign-in link"
      />
    </main>
  );
}
