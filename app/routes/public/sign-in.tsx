import { data, Form, redirect, useNavigation } from "react-router";

import { SignInForm } from "~/components/sign-in-form";
import { servicesContext } from "~/context";
import { joinPath, joinReturnCookie, joinSessionId } from "~/lib/attendance";
import { RETURN_COOKIE } from "~/lib/liminal";
import { landingPath } from "~/lib/membership";
import { APP_PATH, APP_RETURN, INCIDENT_PATH, INCIDENT_RETURN } from "~/lib/sign-in-return";
import { signInWithCode, startSignIn } from "~/lib/sign-in.server";
import type { Route } from "./+types/sign-in";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Sign in · Limicon" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { viewer, settings, membership } = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  // A session's Join link sends visitors here first, and signing in goes on to the meeting.
  const join = joinSessionId(query.get("join"));
  // So does the contact form, for a member who'd rather submit an Incident Report.
  const incident = !join && query.has("incident");
  // And so does the app on a phone, which opens the console for admins.
  const app = !join && !incident && query.has("app");
  if (viewer) throw redirect(join ? joinPath(join) : incident ? INCIDENT_PATH : app ? APP_PATH : landingPath((await membership()).status));
  // Signing in here lands in Limicon, even after starting to sign in on Liminal Calendar.
  const headers = new Headers();
  headers.append("Set-Cookie", `${RETURN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  headers.append("Set-Cookie", joinReturnCookie(incident ? INCIDENT_RETURN : app ? APP_RETURN : join));
  return data(
    {
      googleEnabled: settings.googleSignInEnabled,
      linkFailed: query.has("error"),
      deactivated: query.has("deactivated"),
      joining: Boolean(join),
      reporting: incident,
    },
    { headers },
  );
}

export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  if (form.get("intent") === "code") return signInWithCode(request, form, services);
  return startSignIn(request, form, services.supabase, services.track);
}

export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
  const busy = useNavigation().state !== "idle";
  if (actionData?.sentTo) {
    return (
      <main className="mx-auto max-w-md p-4 pt-16">
        <h1 className="text-2xl font-semibold">Check Your Email</h1>
        <p className="mt-4">
          We sent a sign-in link to <strong>{actionData.sentTo}</strong>. <span className="[@media(display-mode:standalone)]:hidden">Open it to finish
          signing in.</span>
        </p>
        {/* Only in the app on a phone's Home Screen: the link opens in the browser, which signs in there instead. */}
        <Form method="post" className="mt-6 hidden space-y-3 [@media(display-mode:standalone)]:block">
          <input type="hidden" name="email" value={actionData.sentTo} />
          <label htmlFor="code" className="block font-medium">Type the 6-digit code from that email</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} required
            aria-describedby={actionData.error ? "code-error" : undefined} className="w-full rounded-lg border border-gray-400 px-3 py-2 text-lg tracking-widest" />
          {actionData.error && <p id="code-error" role="alert" className="text-red-700 dark:text-red-400">{actionData.error}</p>}
          <button type="submit" name="intent" value="code" disabled={busy} className="w-full rounded-lg bg-gray-900 px-3 py-2 text-white disabled:opacity-60 dark:bg-gray-100 dark:text-gray-900">
            Sign in
          </button>
        </Form>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md p-4 pt-16">
      <h1 className="text-2xl font-semibold">Sign In or Create an Account</h1>
      {loaderData.joining && <p className="mt-4">Sign in to join your session. We'll take you straight there.</p>}
      {loaderData.reporting && <p className="mt-4">Sign in to open the Incident Report form. We'll take you straight there.</p>}
      {loaderData.deactivated && (
        <p role="status" className="mt-4">
          Your account is deactivated, and you're signed out. The Organizing Team has kept its information. To
          reactivate it, email <a href="mailto:team@limicon.org" className="underline">team@limicon.org</a>.
        </p>
      )}
      {loaderData.linkFailed && (
        <p role="alert" className="mt-4 text-red-700 dark:text-red-400">
          That sign-in link didn't work. Each link works once and expires after an hour, and
          asking for a new link cancels the one before. Request a new one below.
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
