import { useId, useRef } from "react";
import { useFetcher } from "react-router";

import { FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { CUSTOM_FORM_INTRO_MAX, CUSTOM_FORM_TITLE_MAX, type CustomFormDetailErrors } from "~/lib/custom-forms";

/**
 * The Add New Form button and the window it opens: the form's title and the text under it.
 * Saving posts to the Forms page, which goes on to the new form's editor to add its questions; a
 * problem shows in the window with everything typed still there.
 */
export function AddFormDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const fetcher = useFetcher<{ errors: CustomFormDetailErrors }>();
  const errors = fetcher.data?.errors;
  const busy = fetcher.state !== "idle";
  const id = useId();

  return (
    <>
      <button type="button" aria-haspopup="dialog" className={primaryButton} onClick={() => dialog.current?.showModal()}>
        Add New Form
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-heading`}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100%-2rem))] overflow-y-auto rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
      >
        <h2 id={`${id}-heading`} className="text-xl font-semibold">Add New Form</h2>
        <p className="mt-1 text-sm">
          Next you add its questions. It stays hidden from members until you choose Show in its editor.
        </p>
        <fetcher.Form method="post" action="/admin/forms" className="mt-5 grid gap-4">
          {errors && <Notice tone="problem">The form isn't saved yet. Fix what's marked below.</Notice>}
          <div>
            <label htmlFor={`${id}-title`} className="mb-1 block font-medium">Title</label>
            <input
              id={`${id}-title`}
              name="title"
              required
              autoFocus
              maxLength={CUSTOM_FORM_TITLE_MAX}
              placeholder="Form title"
              aria-invalid={errors?.title ? true : undefined}
              aria-describedby={errors?.title ? `${id}-title-error` : undefined}
              className={`${inputClass} text-2xl font-semibold`}
            />
            <FieldError id={`${id}-title-error`} message={errors?.title} />
          </div>
          <div>
            <label htmlFor={`${id}-intro`} className="mb-1 block font-medium">
              Text under the title <span className="font-normal">(optional)</span>
            </label>
            <textarea
              id={`${id}-intro`}
              name="intro"
              rows={3}
              maxLength={CUSTOM_FORM_INTRO_MAX}
              placeholder="What the form is for, and who should fill it in"
              aria-invalid={errors?.intro ? true : undefined}
              aria-describedby={errors?.intro ? `${id}-intro-error` : undefined}
              className={inputClass}
            />
            <FieldError id={`${id}-intro-error`} message={errors?.intro} />
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Adding…" : "Add questions"}</button>
            <button type="button" onClick={() => dialog.current?.close()} className={secondaryButton}>Cancel</button>
          </div>
        </fetcher.Form>
      </dialog>
    </>
  );
}
