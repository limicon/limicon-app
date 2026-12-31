import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { CO_CREATION_MAX } from "~/lib/co-creation";

/**
 * The button that opens Co-Creation Meeting Input, and the pop-up: one large text box, sent to the
 * Organizing Team to read at a meeting. What's typed stays if the pop-up is closed, or if sending
 * fails, and clears once it's sent.
 */
export function CoCreationInput() {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const thanks = useRef<HTMLParagraphElement>(null);
  const fetcher = useFetcher<{ ok: true } | { ok: false; problem: string }>();
  const [sent, setSent] = useState(false);
  const busy = fetcher.state !== "idle";
  const problem = fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;
  const id = useId();

  useEffect(() => {
    if (!fetcher.data?.ok) return;
    form.current?.reset();
    setSent(true);
  }, [fetcher.data]);
  useEffect(() => {
    if (sent) thanks.current?.focus();
  }, [sent]);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="mem-w-btn"
        onClick={() => {
          setSent(false);
          dialog.current?.showModal();
        }}
      >
        Submit suggestions
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-heading`}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(42rem,calc(100%-2rem))] overflow-y-auto rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      >
        <h2 id={`${id}-heading`} className="text-xl font-semibold">Co-Creation Meeting Input</h2>
        {sent && (
          <div className="mt-4 grid justify-items-start gap-4">
            <p ref={thanks} tabIndex={-1} className="outline-none">Thank you. We’ll read your suggestions at the meeting.</p>
            <button type="button" onClick={() => dialog.current?.close()} className={primaryButton}>Close</button>
          </div>
        )}
        <fetcher.Form ref={form} method="post" action="/members/co-creation" hidden={sent} className={sent ? undefined : "mt-3 grid gap-4"}>
          <div>
            <label htmlFor={`${id}-body`} className="font-medium">Your suggestions</label>
            <p id={`${id}-help`} className="mt-1 text-sm">The Organizing Team will see your name with what you write.</p>
            <textarea
              id={`${id}-body`}
              name="body"
              rows={10}
              required
              maxLength={CO_CREATION_MAX}
              aria-describedby={`${id}-help`}
              className={`${inputClass} mt-2`}
            />
          </div>
          {problem && <p role="alert" className="font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Sending…" : "Submit"}</button>
            <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>Cancel</button>
          </div>
        </fetcher.Form>
      </dialog>
    </>
  );
}
