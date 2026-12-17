import { useEffect, useId, useRef } from "react";

import { secondaryButton } from "~/components/admin-ui";

/**
 * A pop-up showing an email as its reader sees it: the subject, and the HTML drawn in a sandboxed
 * frame, so nothing in it runs or reaches the page.
 */
export function EmailPreview({ open, onClose, subject, html, note }: { open: boolean; onClose: () => void; subject: string; html: string; note?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      className="m-auto w-[min(44rem,calc(100%-2rem))] rounded-lg p-0 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <div className="flex items-start justify-between gap-4 border-b border-brand-c9dadc px-5 py-4 dark:border-brand-24363b">
        <div className="min-w-0">
          <h2 id={id} className="text-sm font-semibold tracking-wide uppercase opacity-70">Preview</h2>
          <p className="mt-1 text-lg font-semibold break-words">{subject || "(No subject)"}</p>
          <p className="text-sm opacity-80">From: Limicon &lt;team@limicon.org&gt;</p>
          {note && <p className="mt-1 text-sm opacity-80">{note}</p>}
        </div>
        <button type="button" onClick={onClose} className={secondaryButton}>Close</button>
      </div>
      {open && <iframe title="The email" sandbox="" srcDoc={html} className="h-[65vh] w-full rounded-b-lg bg-white" />}
    </dialog>
  );
}
