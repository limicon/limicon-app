import { useId, useState } from "react";

import { inputClass } from "~/components/admin-ui";
import { matchAdmins, MAX_SUGGESTIONS } from "~/lib/admin-tags";
import { isTeam, TEAM_TAGS, teamsAmong, type TagPerson } from "~/lib/mentions";

/**
 * A Tag admins answer: the member types part of an admin's name, picks from the admins it
 * suggests, and each one picked shows as a name with × to take it off. Only admins are suggested,
 * and the form posts their ids under `name`. When `admins` says which teams
 * they're on, those are suggested too and posted as `team`, with `teams` to say they were offered
 * (admin-roles.ts → readTeams).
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
  const [tags, setChosen] = useState<string[]>([...initial]);
  // The list can change while the form is open, once a refused form reloads it.
  const chosen = tags.filter((tagged) => isTeam(tagged) || admins.some((a) => a.id === tagged));
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = typed.trim()
    ? [...matchAdmins(teamsAmong(admins), typed, chosen), ...matchAdmins(admins, typed, chosen).slice(0, MAX_SUGGESTIONS)]
    : [];
  const showList = open && matches.length > 0;

  const choose = (picked: { id: string }) => {
    setChosen((now) => [...now, picked.id]);
    setTyped("");
    setActive(0);
  };

  return (
    <div className="grid gap-2">
      {admins.some((a) => a.teams) && <input type="hidden" name="teams" value="1" />}
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={chosenLabel}>
          {chosen.map((tagged) => {
            const admin = [...TEAM_TAGS, ...admins].find((a) => a.id === tagged)!;
            return (
              <li key={tagged} className="flex items-center gap-1 rounded-full bg-brand-e2e8e9 py-1 pr-1 pl-3 text-sm dark:bg-brand-24363b">
                {admin.name}
                <input type="hidden" name={isTeam(tagged) ? "team" : name} value={tagged} />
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
                {isTeam(admin.id) && <span className="text-sm opacity-75"> · everyone on it</span>}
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
