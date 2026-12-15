import { useId } from "react";
import { useFetcher } from "react-router";

import { HONEYPOT_FIELD } from "~/lib/contact";

/**
 * Join the Mailing List (PUB-3): an address goes straight onto the list admins see. The home page
 * shows it between Limicons to visitors without a ticket, since ticket holders already get the
 * team's email. It floats over the night dock in the corner, in the dock's white-on-dark look.
 */
export function MailingListSignup() {
  const fetcher = useFetcher<{ joined: true } | { errors: { email?: string } }>();
  const inputId = useId();
  const result = fetcher.data;
  const joined = fetcher.state === "idle" && result && "joined" in result;
  const error = result && "errors" in result ? result.errors.email : undefined;

  return (
    <section
      aria-labelledby={`${inputId}-title`}
      data-no-light
      className="fixed bottom-4 left-4 z-20 w-[min(22rem,calc(100%-2rem))] rounded-lg border border-white/20 bg-black/55 p-4 text-sm text-white shadow-lg backdrop-blur-sm"
    >
      <h2 id={`${inputId}-title`} className="text-base font-semibold">Join the Mailing List</h2>
      {joined ? (
        <p role="status" className="mt-1">Thanks! You're on the list.</p>
      ) : (
        <>
          <p className="mt-1 opacity-85">Hear about the next Limicon.</p>
          <fetcher.Form method="post" action="/mailing-list" noValidate className="mt-3 grid gap-1">
            <div className="flex gap-2">
              <label htmlFor={inputId} className="sr-only">Email address</label>
              <input
                id={inputId}
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="Enter your email"
                aria-invalid={!!error}
                aria-describedby={error ? `${inputId}-error` : undefined}
                className="min-w-0 flex-1 rounded-[var(--site-radius)] bg-white px-3 py-2 text-gray-900"
              />
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <input name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" />
              </div>
              <button
                type="submit"
                disabled={fetcher.state !== "idle"}
                className="rounded-[var(--site-radius)] bg-white px-4 py-2 font-semibold text-gray-900 hover:bg-white/85 disabled:opacity-60"
              >
                Join
              </button>
            </div>
            {error && <p id={`${inputId}-error`} className="font-medium text-[#F2B8B5]">{error}</p>}
          </fetcher.Form>
        </>
      )}
    </section>
  );
}
