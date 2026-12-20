import { useId, useState } from "react";

import { inputClass } from "~/components/admin-ui";
import { matchGuests, type EventGuest } from "~/lib/admin-events";
import { MAX_SUGGESTIONS } from "~/lib/admin-tags";
import { peopleCount } from "~/lib/inbox-groups";
import { normalizeEmail } from "~/lib/validation";

/**
 * An event's guests: typing part of a name suggests groups and admins, and a whole email address
 * can be added as it is. Each guest shows with × to take them off, and the form posts their keys
 * as `guest`.
 */
export function GuestField({ id, options, initial, describedBy }: { id: string; options: readonly EventGuest[]; initial: readonly EventGuest[]; describedBy?: string }) {
  const [chosen, setChosen] = useState<EventGuest[]>([...initial]);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const email = normalizeEmail(typed);
  const matches: EventGuest[] = [
    ...matchGuests(options, typed, chosen.map((c) => c.key)).slice(0, MAX_SUGGESTIONS),
    ...(email && !chosen.some((c) => c.key === `email:${email}`) ? [{ key: `email:${email}`, name: email, kind: "email" as const }] : []),
  ];
  const showList = open && matches.length > 0;
  const choose = (guest: EventGuest) => {
    setChosen((now) => (now.some((c) => c.key === guest.key) ? now : [...now, guest]));
    setTyped("");
    setActive(0);
  };
  const hint = (guest: EventGuest) => (guest.kind === "group" ? `Group, ${peopleCount(guest.people ?? 0)}` : guest.kind === "email" ? "Invite this address" : null);

  return (
    <div className="grid gap-2">
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          placeholder="Organizing Team, a name or an email"
          value={typed}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${listId}-${active}` : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            setTyped(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            // An address typed in full counts, so leaving the box doesn't lose it.
            if (email) choose({ key: `email:${email}`, name: email, kind: "email" });
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && showList) {
              // Closes the list, not the pop-up around it.
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            } else if (event.key === "Enter" && typed.trim()) {
              event.preventDefault();
              if (showList) choose(matches[active]!);
            } else if (showList && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              setActive((i) => (i + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
            }
          }}
          className={inputClass}
        />
        {showList && (
          <ul id={listId} role="listbox" aria-label="Guests to add"
            className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-brand-c9dadc bg-white shadow-lg dark:border-brand-24363b dark:bg-brand-12201f">
            {matches.map((guest, i) => (
              <li
                key={guest.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                // Chosen before the box loses focus and closes the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(guest);
                }}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 ${i === active ? "bg-brand-e2e8e9 dark:bg-brand-24363b" : ""}`}
              >
                {guest.name}
                {hint(guest) && <span className="ml-2 text-xs opacity-75">{hint(guest)}</span>}
              </li>
            ))}
          </ul>
        )}
        {open && typed.trim() && !matches.length && <p className="mt-1 text-sm opacity-80" aria-live="polite">Nobody new by that name. You can type a whole email address.</p>}
      </div>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Guests">
          {chosen.map((guest) => (
            <li key={guest.key} className="flex items-center gap-1 rounded-full bg-brand-e2e8e9 py-1 pr-1 pl-3 text-sm [overflow-wrap:anywhere] dark:bg-brand-24363b">
              {guest.name}
              {guest.kind === "group" && <span className="text-xs opacity-75">({guest.people})</span>}
              <input type="hidden" name="guest" value={guest.key} />
              <button type="button" onClick={() => setChosen((now) => now.filter((c) => c.key !== guest.key))} aria-label={`Remove ${guest.name}`}
                className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/10">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
