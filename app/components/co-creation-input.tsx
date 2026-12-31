import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { AddedFormProvider, AddedQuestions, AddedSections } from "~/components/added-questions";
import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { CO_CREATION_MAX } from "~/lib/co-creation";
import type { FormAdditions } from "~/lib/form-builder";
import type { Wording } from "~/lib/form-wording";

/** The form as admins worded it, with the questions they added. */
export type CoCreationFormSetup = { wording: Wording; additions: FormAdditions };

/**
 * The button that opens Co-Creation Meeting Input, and the pop-up: one large text box, sent to the
 * Organizing Team to read at a meeting. What's typed stays if the pop-up is closed, or if sending
 * fails, and clears once it's sent.
 */
export function CoCreationInput({ wording, additions }: CoCreationFormSetup) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Each opening after something was sent starts with an empty form.
  const [round, setRound] = useState(0);
  const sent = useRef(false);
  const id = useId();

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className="mem-w-btn"
        onClick={() => {
          if (sent.current) setRound((n) => n + 1);
          sent.current = false;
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
        <h2 id={`${id}-heading`} className="text-xl font-semibold">{wording.title}</h2>
        <CoCreationForm key={round} wording={wording} additions={additions} onSent={() => (sent.current = true)} onClose={() => dialog.current?.close()} />
      </dialog>
    </>
  );
}

/**
 * The form itself, also on a page of its own for shared links (routes/members/co-creation.tsx).
 * With `onClose` it has buttons that close the pop-up around it. With `preview` nothing is sent.
 */
export function CoCreationForm({ wording, additions, onSent, onClose, preview = false }: CoCreationFormSetup & { onSent?: () => void; onClose?: () => void; preview?: boolean }) {
  const thanks = useRef<HTMLParagraphElement>(null);
  const fetcher = useFetcher<{ ok: true } | { ok: false; problem: string; errors?: Record<string, string> }>();
  const busy = fetcher.state !== "idle";
  const sent = fetcher.data?.ok === true;
  const problem = fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;
  const id = useId();

  useEffect(() => {
    if (!sent) return;
    onSent?.();
    thanks.current?.focus();
  }, [sent]);

  if (sent) {
    return (
      <div className="mt-4 grid justify-items-start gap-4">
        <p ref={thanks} tabIndex={-1} className="whitespace-pre-line outline-none">{wording.sent}</p>
        {onClose && <button type="button" onClick={onClose} className={primaryButton}>Close</button>}
      </div>
    );
  }
  return (
    <fetcher.Form method="post" action="/members/co-creation" onSubmit={preview ? (event) => event.preventDefault() : undefined} className="mt-3 grid gap-4">
      <div>
        <label htmlFor={`${id}-body`} className="font-medium">{wording.body}</label>
        <p id={`${id}-help`} className="mt-1 text-sm whitespace-pre-line">{wording["body.help"]}</p>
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
      <AddedFormProvider formId="co-creation" additions={additions} errors={fetcher.data && !fetcher.data.ok ? fetcher.data.errors : undefined} cards={false}>
        <AddedQuestions slot="form" />
        <AddedSections slot="form" />
      </AddedFormProvider>
      {problem && <p role="alert" className="font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || preview} className={`${primaryButton} ${preview ? "opacity-60" : ""}`}>{busy ? "Sending…" : "Submit"}</button>
        {onClose && <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>}
        {preview && <span className="text-sm">This is a preview, so nothing here is sent.</span>}
      </div>
    </fetcher.Form>
  );
}
