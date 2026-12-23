import { useId, useState } from "react";

import { inputClass } from "~/components/admin-ui";
import { matchAdmins, MAX_SUGGESTIONS } from "~/lib/admin-tags";
import { ORGANIZING_TEAM, type TagPerson } from "~/lib/mentions";

/**
 * A Tag admins answer: the member types part of an admin's name, picks from the admins it
 * suggests, and each one picked shows as a name with × to take it off. Only admins are suggested,
 * and the form posts their ids under `name`. When `admins` marks who's on the Organizing Team, the
 * team is suggested too: choosing it adds each of its people, so any of them can be taken off.
 */
export function AdminTagField({
  id,
  name,
  admins,
  initial,
  describedBy,
  invalid,
  disabled,
  placeholder = "Start typing an admin's name",
  noMatch = "No admin by that name.",
  chosenLabel = "Admins tagged",
}: {
  id: string;
  name: string;
  admins: readonly TagPerson[];
  initial: readonly string[];
  describedBy?: string;
  invalid?: boolean;
  disabled?: boolean;
  placeholder?: string;
  noMatch?: string;
  chosenLabel?: string;
}) {
  const [chosen, setChosen] = useState<string[]>(() => initial.filter((tagged) => admins.some((a) => a.id === tagged)));
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const team = admins.filter((a) => a.organizing && !chosen.includes(a.id)).map((a) => a.id);
  const matches = typed.trim()
    ? [...(team.length ? matchAdmins([ORGANIZING_TEAM], typed) : []), ...matchAdmins(admins, typed, chosen).slice(0, MAX_SUGGESTIONS)]
    : [];
  const showList = open && matches.length > 0;

  const choose = (picked: { id: string }) => {
    setChosen((now) => [...now, ...(picked.id === ORGANIZING_TEAM.id ? team : [picked.id])]);
    setTyped("");
    setActive(0);
  };

  return (
    <div className="grid gap-2">
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={chosenLabel}>
          {chosen.map((tagged) => {
            const admin = admins.find((a) => a.id === tagged)!;
            return (
              <li key={tagged} className="flex items-center gap-1 rounded-full bg-brand-e2e8e9 py-1 pr-1 pl-3 text-sm dark:bg-brand-24363b">
                {admin.name}
                <input type="hidden" name={name} value={tagged} />
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => setChosen((now) => now.filter((other) => other !== tagged))}
                  aria-label={`Remove ${admin.name}`}
                  className="grid size-6 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="relative max-w-md">
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          disabled={disabled}
          placeholder={placeholder}
          value={typed}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${active}` : undefined}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            setTyped(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            // Enter chooses a name. It never sends the form around it with a name half typed.
            if (event.key === "Enter" && typed.trim()) event.preventDefault();
            if (!showList) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((i) => (i + 1) % matches.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((i) => (i - 1 + matches.length) % matches.length);
            } else if (event.key === "Enter") {
              choose(matches[active]!);
            }
          }}
          className={`${inputClass} w-full`}
        />
        {showList && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Admins"
            className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-brand-c9dadc bg-white shadow-lg dark:border-brand-24363b dark:bg-brand-12201f"
          >
            {matches.map((admin, i) => (
              <li
                key={admin.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                // Chosen before the box loses focus and closes the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(admin);
                }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 ${i === active ? "bg-brand-e2e8e9 dark:bg-brand-24363b" : ""}`}
              >
                {admin.name}
                {admin.id === ORGANIZING_TEAM.id && <span className="text-sm opacity-75"> · adds everyone on it</span>}
              </li>
            ))}
          </ul>
        )}
        {open && typed.trim() && matches.length === 0 && (
          <p className="mt-1 text-sm opacity-80" aria-live="polite">{noMatch}</p>
        )}
      </div>
    </div>
  );
}
