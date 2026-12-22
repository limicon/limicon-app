import { useEffect, useRef, useState } from "react";

export type DropdownOption = { value: string; label: string };

/**
 * A button that opens a list of checkboxes, for picking several people from a long list without
 * a column each, or where a bare checkbox would be easy to click by accident. The boxes submit with the surrounding form under `name`, open or closed.
 */
export function CheckboxDropdown({ name, label, options, defaultValues, emptyText, inline = false }: {
  name: string;
  /** What the list is of, for screen readers: "Admins for Sessions". */
  label: string;
  options: DropdownOption[];
  defaultValues: string[];
  /** Shown on the button when nothing is ticked. */
  emptyText: string;
  /** Opens the list in the page's flow rather than over it, for inside a box that scrolls and would cut it off. */
  inline?: boolean;
}) {
  const [checked, setChecked] = useState(() => new Set(defaultValues));
  const ref = useRef<HTMLDetailsElement>(null);

  // Close on a click elsewhere or Escape, like a menu. Not as the mouse goes down: closing an inline
  // list moves what's under it, so a button pressed there would be gone before the click landed.
  useEffect(() => {
    const close = (e: MouseEvent | KeyboardEvent) => {
      const el = ref.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        el.open = false;
        el.querySelector("summary")?.focus();
      } else if (!el.contains(e.target as Node)) {
        el.open = false;
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  const toggle = (value: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(value);
      else next.delete(value);
      return next;
    });
  const allOn = options.length > 0 && options.every((o) => checked.has(o.value));
  const picked = options.filter((o) => checked.has(o.value)).map((o) => o.label);

  return (
    <details ref={ref} className="group relative">
      <summary className="flex w-full cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-brand-c9dadc bg-white px-3 py-1.5 text-left text-sm dark:border-brand-24363b dark:bg-brand-12201f [&::-webkit-details-marker]:hidden">
        <span className="sr-only">{label}: </span>
        <span className={`mr-auto ${picked.length === 0 ? "opacity-70" : ""}`}>{picked.length === 0 ? emptyText : picked.join(", ")}</span>
        <span aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180">▾</span>
      </summary>
      <fieldset className={`${inline ? "" : "absolute right-0 z-20 w-max min-w-full max-w-[min(24rem,90vw)] shadow-lg"} mt-1 max-h-72 [overflow-wrap:anywhere] overflow-y-auto rounded-lg border border-brand-c9dadc bg-white p-2 dark:border-brand-24363b dark:bg-brand-12201f`}>
        <legend className="sr-only">{label}</legend>
        {options.length > 2 && <label className="flex cursor-pointer items-center gap-2 rounded-lg border-b border-brand-e2e8e9 px-2 py-1.5 text-sm font-semibold hover:bg-brand-e2e8e9/50 dark:border-brand-1c3238 dark:hover:bg-brand-1c3238">
          <input type="checkbox" checked={allOn} onChange={(e) => setChecked(e.target.checked ? new Set(options.map((o) => o.value)) : new Set())} className="size-4 accent-brand-15383f" />
          Select all
        </label>}
        {options.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-brand-e2e8e9/50 dark:hover:bg-brand-1c3238">
            <input type="checkbox" name={name} value={o.value} checked={checked.has(o.value)} onChange={(e) => toggle(o.value, e.target.checked)} className="size-4 accent-brand-15383f" />
            {o.label}
          </label>
        ))}
      </fieldset>
    </details>
  );
}
