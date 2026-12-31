import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { TEMPLATE_NAME_MAX } from "~/lib/updates";

/** The pop-ups for saving, updating and deleting templates, shared by Announcements posts and email campaigns. */

/** Answers an "are you sure" pop-up, which starts on No. */
export function YesNo({ working, problem, onYes, onNo }: { working: string | null; problem: string | null; onYes: () => void; onNo: () => void }) {
  return (
    <>
      {problem && <Problem>{problem}</Problem>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" disabled={working !== null} onClick={onYes} className={primaryButton}>{working ?? "Yes"}</button>
        <button type="button" data-start-here onClick={onNo} className={secondaryButton}>No</button>
      </div>
    </>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-3 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{children}</p>;
}

/** A pop-up whose contents are made afresh each time it opens. */
export function TemplateDialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // A stray Enter shouldn't overwrite or delete a template, so those pop-ups start on No.
      el.querySelector<HTMLElement>("[data-start-here]")?.focus();
    } else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <h2 id={id} className="text-lg font-semibold">{title}</h2>
      {open && children}
    </dialog>
  );
}

/** Asks what to call a new template. */
export function SaveTemplate({ help, saving, problem, onSave, onCancel }: {
  help: string;
  saving: boolean;
  problem: string | null;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const id = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) onSave(name);
      }}
    >
      <label htmlFor={id} className="mt-4 block font-medium">Title of the template</label>
      <input
        id={id}
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        maxLength={TEMPLATE_NAME_MAX}
        autoComplete="off"
        className={`${inputClass} mt-1`}
      />
      <p className="mt-2 text-sm opacity-80">{help}</p>
      {problem && <Problem>{problem}</Problem>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={saving || !name.trim()} className={primaryButton}>{saving ? "Saving…" : "Save template"}</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}
