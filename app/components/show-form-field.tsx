import { useId, useRef } from "react";

import { card, primaryButton } from "~/components/admin-ui";

/**
 * The editor's Show and Hide choice for a whole form, posted as `shown=on` when shown. Choosing
 * Show opens a window saying when members will see the form, since some forms appear only once
 * they apply to someone. Nothing changes for members until the form is saved.
 */
export function ShowFormField({
  title,
  whenShown,
  shown,
  onChange,
}: {
  title: string;
  /** When a shown form appears on members' Home. */
  whenShown: string;
  shown: boolean;
  onChange: (shown: boolean) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const choice = (value: boolean, label: string, text: string) => (
    <label className="flex items-start gap-3 rounded border border-[#C9DADC] p-3 has-[:checked]:border-[#15383F] has-[:checked]:bg-[#E3EEF0] dark:border-[#24363B] dark:has-[:checked]:border-[#8CC7D3] dark:has-[:checked]:bg-[#24363B]">
      <input
        type="radio"
        name={`${id}-shown`}
        checked={shown === value}
        onChange={() => {
          onChange(value);
          if (value) dialog.current?.showModal();
        }}
        className="mt-1 size-4"
      />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm">{text}</span>
      </span>
    </label>
  );
  return (
    <section className={`${card} grid gap-3`} aria-labelledby={`${id}-heading`}>
      {shown && <input type="hidden" name="shown" value="on" />}
      <h2 id={`${id}-heading`} className="text-xl font-semibold">Show or hide this form</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {choice(true, "Show", whenShown)}
        {choice(false, "Hide", "Members never see it: it isn't on Home, and its link takes them to Home instead. You can still view it here.")}
      </div>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-dialog`}
        className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-[#12201F] dark:text-[#E3EEF0]"
      >
        <h2 id={`${id}-dialog`} className="text-xl font-semibold">When members see {title}</h2>
        <p className="mt-3">{whenShown}</p>
        <p className="mt-3 text-sm">Save the form to make the change.</p>
        {/* Not a method="dialog" form: this window sits inside the editor's own form. */}
        <button type="button" onClick={() => dialog.current?.close()} className={`${primaryButton} mt-5`}>OK</button>
      </dialog>
    </section>
  );
}
