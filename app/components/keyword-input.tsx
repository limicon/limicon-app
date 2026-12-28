import { useState } from "react";

import { inputClass } from "~/components/admin-ui";
import { GripDots, useReorder } from "~/components/use-reorder";
import { cleanKeyword, LIMITS, splitKeywords } from "~/lib/profile-form";
import { moveItem } from "~/lib/reorder";

/**
 * Free-typed keywords as removable chips. Enter or a comma turns what's typed into a chip; each
 * chip posts as `name`, and anything still in the box posts as `${name}Draft`, so nothing typed
 * is lost when the member saves without pressing Enter. Chips drag into any order, and the order
 * is saved.
 */
export function KeywordInput({
  name,
  label,
  help,
  initial,
  error,
  mark,
}: {
  name: string;
  label: string;
  help: string;
  initial: string[];
  error?: string;
  /** After the label, such as (required). */
  mark?: React.ReactNode;
}) {
  const [keywords, setKeywords] = useState(initial);
  const [draft, setDraft] = useState("");
  const id = `${name}-input`;
  const reorder = useReorder<HTMLUListElement>("row", keywords.length, (from, to) => setKeywords((current) => moveItem(current, from, to)));

  function add(value: string) {
    setKeywords((current) => splitKeywords([...current, value]).slice(0, LIMITS.keywords));
    setDraft("");
  }

  return (
    <div>
      <label htmlFor={id} className="font-medium">{label}{mark}</label>
      <p id={`${id}-help`} className="text-sm opacity-80">{help}</p>
      {keywords.length > 0 && (
        <ul ref={reorder.list} className="mt-2 flex flex-wrap gap-2" aria-label={`Your ${label.toLowerCase()}`}>
          {keywords.map((keyword, i) => (
            <li
              key={keyword.toLowerCase()}
              {...reorder.item(i)}
              className={`inline-flex cursor-grab items-center gap-1 rounded-full bg-brand-e1eef0 p-1 text-sm font-medium text-brand-15383f select-none dark:bg-brand-1c3238 dark:text-brand-e3eef0 ${reorder.dragging === i ? "cursor-grabbing opacity-70 ring-2 ring-brand-1f6f86" : ""}`}
            >
              <button {...reorder.handle(i, keyword)} className="grid size-6 cursor-grab touch-none place-items-center rounded-full opacity-70 hover:bg-black/10 dark:hover:bg-white/10">
                <GripDots />
              </button>
              <input type="hidden" name={name} value={keyword} />
              {keyword}
              <button
                type="button"
                onClick={() => confirm(`Remove “${keyword}”?`) && setKeywords((current) => current.filter((k) => k !== keyword))}
                className="grid size-6 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                aria-label={`Remove ${keyword}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {reorder.announcement}
      <input
        id={id}
        name={`${name}Draft`}
        value={draft}
        maxLength={LIMITS.keyword * 4}
        onChange={(event) => {
          const value = event.target.value;
          if (value.includes(",")) add(value);
          else setDraft(value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (cleanKeyword(draft)) add(draft);
          } else if (event.key === "Backspace" && !draft && keywords.length) {
            setKeywords((current) => current.slice(0, -1));
          }
        }}
        placeholder="Type one, then press Enter"
        aria-describedby={[`${id}-help`, error && `${id}-error`].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        className={`${inputClass} mt-2`}
      />
      {error && <p id={`${id}-error`} className="mt-1 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{error}</p>}
    </div>
  );
}
