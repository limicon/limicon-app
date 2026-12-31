import { useId, useState } from "react";
import { useFetcher } from "react-router";

import { HumanCheck } from "~/components/human-check";
import { HONEYPOT_FIELD } from "~/lib/contact";

/**
 * Join the Mailing List (PUB-3): an address goes straight onto the list admins see. The home page
 * shows it between Limicons to visitors without a ticket, since ticket holders already get the
 * team's email. It floats over the night dock, in the dock's white-on-dark look: in the corner
 * by the water on wide screens (the `dockwide` variant in app.css); on phones and upright tablets, where the
 * dock fills the foot of the screen, it folds into a button under the menu that opens the box.
 */
export function MailingListSignup() {
  const inputId = useId();
  const [open, setOpen] = useState(false);

  return (
    <>
    {!open && (
      <button
        type="button"
        aria-controls={`${inputId}-box`}
        aria-expanded={false}
        data-no-light
        onClick={() => setOpen(true)}
        className="fixed top-16 left-3 z-20 rounded-lg border border-white/40 bg-black/55 px-3.5 py-1.5 text-sm font-medium text-white shadow-lg backdrop-blur-sm dockwide:hidden"
      >
        <span aria-hidden="true">✉ </span>Mailing list
      </button>
    )}
    <section
      id={`${inputId}-box`}
      aria-labelledby={`${inputId}-title`}
      data-no-light
      className={`lc-mailing-box ${open ? "" : "hidden dockwide:block"} fixed top-16 left-3 z-20 w-[min(22rem,calc(100%-1.5rem))] rounded-lg border border-white/20 bg-black/70 p-4 text-sm text-white shadow-lg backdrop-blur-sm dockwide:top-auto dockwide:right-4 dockwide:bottom-4 dockwide:left-auto dockwide:bg-black/55`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={`${inputId}-title`} className="text-base font-semibold">Join the Mailing List</h2>
        <button
          type="button"
          aria-label="Close the mailing list box"
          onClick={() => setOpen(false)}
          className="-mt-1 -mr-1 px-1.5 text-xl leading-none opacity-80 hover:opacity-100 dockwide:hidden"
        >
          ×
        </button>
      </div>
      <MailingListForm intro="Hear about the next Limicon." />
    </section>
    </>
  );
}

/** The box for an email address, white on dark, and its thanks. `intro` says what joining is for. */
export function MailingListForm({ intro }: { intro: string }) {
  const fetcher = useFetcher<{ joined: true } | { errors: { email?: string } } | { error: string }>();
  const inputId = useId();
  // The human check waits until they start, so just opening the page loads nothing from it.
  const [started, setStarted] = useState(false);
  const result = fetcher.data;
  const joined = fetcher.state === "idle" && result && "joined" in result;
  const error = result && "errors" in result ? result.errors.email : undefined;
  const refused = result && "error" in result ? result : undefined;

  return joined ? (
      <p role="status" className="mt-1">Thanks! You're on the list.</p>
    ) : (
      <>
        <p className="mt-1 opacity-85">{intro}</p>
        <fetcher.Form method="post" action="/mailing-list" noValidate className="mt-3 grid gap-1">
          <div className="flex gap-2">
            <label htmlFor={inputId} className="sr-only">Email address</label>
            {/* 16px on phones: iPhones zoom the page in on anything smaller. */}
            <input
              id={inputId}
              name="email"
              type="email"
              required
              autoComplete="email"
              onFocus={() => setStarted(true)}
              placeholder="Enter your email"
              aria-invalid={!!error}
              aria-describedby={error ? `${inputId}-error` : undefined}
              className="min-w-0 flex-1 rounded-[var(--site-radius)] bg-white px-3 py-2 text-gray-900 max-lg:text-base"
            />
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <input name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" />
            </div>
            <button
              type="submit"
              disabled={fetcher.state !== "idle"}
              className="rounded-[var(--site-radius)] bg-white px-4 py-2 font-semibold text-gray-900 hover:bg-[#fbf5ec]/85 disabled:opacity-60"
            >
              Join
            </button>
          </div>
          {started && <div className="mt-2"><HumanCheck action="mailing-list" theme="dark" spent={refused} /></div>}
          {refused && fetcher.state === "idle" && <p role="alert" className="font-medium text-[#F2B8B5]">{refused.error}</p>}
          {error && <p id={`${inputId}-error`} className="font-medium text-[#F2B8B5]">{error}</p>}
        </fetcher.Form>
      </>
  );
}
