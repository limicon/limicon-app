import { useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { RichTextEditor } from "~/components/rich-text-editor";
import { POLICY_TITLE_MAX } from "~/lib/site-documents";

export type AddPolicyErrors = { title?: string; body?: string };

/**
 * The Add New Policy button and the window it opens: the policy's title, set like the headline it
 * becomes, over the rich text editor. Saving posts to the Policies page, which goes on to show
 * the new policy; a problem shows in the window with everything typed still there. Closing the
 * window keeps what's typed until the page is left, so a slip of the Escape key loses nothing.
 */
export function AddPolicyDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  // The editor is a large download, so it waits until the window is first opened.
  const [opened, setOpened] = useState(false);
  const fetcher = useFetcher<{ errors: AddPolicyErrors }>();
  const errors = fetcher.data?.errors;
  const busy = fetcher.state !== "idle";
  const id = useId();

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={primaryButton}
        onClick={() => {
          setOpened(true);
          dialog.current?.showModal();
        }}
      >
        Add New Policy
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-heading`}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(48rem,calc(100%-2rem))] overflow-y-auto rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      >
        <h2 id={`${id}-heading`} className="text-xl font-semibold">Add New Policy</h2>
        <p className="mt-1 text-sm">When you save, it's public straight away, with a link in the site map at the bottom of the website.</p>
        {opened && (
          <fetcher.Form method="post" action="/admin/policies" className="mt-5 grid gap-4">
            {errors && <Notice tone="problem">The policy isn't saved yet. Fix what's marked below.</Notice>}
            <div>
              <label htmlFor={`${id}-title`} className="mb-1 block font-medium">Title</label>
              <input
                id={`${id}-title`}
                name="title"
                required
                autoFocus
                maxLength={POLICY_TITLE_MAX}
                placeholder="Policy title"
                aria-invalid={errors?.title ? true : undefined}
                aria-describedby={errors?.title ? `${id}-title-error` : undefined}
                className={`${inputClass} text-2xl font-semibold`}
              />
              <FieldError id={`${id}-title-error`} message={errors?.title} />
            </div>
            <div>
              <p className="mb-1 font-medium">Policy</p>
              <RichTextEditor name="body" initial={null} label="Policy" describedBy={`${id}-body-error`} />
              <FieldError id={`${id}-body-error`} message={errors?.body} />
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save policy"}</button>
              <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>Cancel</button>
            </div>
          </fetcher.Form>
        )}
      </dialog>
    </>
  );
}
