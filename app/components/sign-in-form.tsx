import { Form, useNavigation } from "react-router";

/**
 * Asks for an email to send a one-time link to, or offers Google. It posts to the page it's on,
 * whose action calls `startSignIn` (app/lib/sign-in.server.ts).
 */
export function SignInForm({
  googleEnabled,
  error,
  submitLabel,
  email = null,
}: {
  googleEnabled: boolean;
  error: string | null;
  submitLabel: string;
  /** An address they gave before, to check or correct. */
  email?: string | null;
}) {
  const busy = useNavigation().state !== "idle";
  return (
    <>
      <Form method="post" className="mt-6 space-y-3">
        <label htmlFor="email" className="block font-medium">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={email ?? ""}
          required
          aria-describedby={error ? "sign-in-error" : undefined}
          className="w-full rounded-lg border border-gray-400 px-3 py-2"
        />
        {error && (
          <p id="sign-in-error" role="alert" className="text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
        <button
          type="submit"
          name="intent"
          value="email"
          disabled={busy}
          className="w-full rounded-lg bg-gray-900 px-3 py-2 text-white disabled:opacity-60 dark:bg-gray-100 dark:text-gray-900"
        >
          {submitLabel}
        </button>
      </Form>

      {googleEnabled && (
        <Form method="post" className="mt-4">
          <button
            type="submit"
            name="intent"
            value="google"
            disabled={busy}
            className="w-full rounded-lg border border-gray-400 px-3 py-2 disabled:opacity-60"
          >
            Continue with Google
          </button>
        </Form>
      )}
    </>
  );
}

/** Asks for the 6-digit code in the email just sent to `email`, instead of opening its link. */
export function SignInCodeForm({ email, error, label, submitLabel, className = "" }: {
  email: string;
  error: string | null;
  label: string;
  submitLabel: string;
  className?: string;
}) {
  const busy = useNavigation().state !== "idle";
  return (
    <Form method="post" className={`mt-6 space-y-3 ${className}`}>
      <input type="hidden" name="email" value={email} />
      <label htmlFor="code" className="block font-medium">{label}</label>
      <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} required
        aria-describedby={error ? "code-error" : undefined} className="w-full rounded-lg border border-gray-400 px-3 py-2 text-lg tracking-widest" />
      {error && <p id="code-error" role="alert" className="text-red-700 dark:text-red-400">{error}</p>}
      <button type="submit" name="intent" value="code" disabled={busy} className="w-full rounded-lg bg-gray-900 px-3 py-2 text-white disabled:opacity-60 dark:bg-gray-100 dark:text-gray-900">
        {submitLabel}
      </button>
    </Form>
  );
}
