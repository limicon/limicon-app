import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { inputClass } from "~/components/admin-ui";
import type { GroupRecipient, Recipient } from "~/lib/inbox";
import { peopleCount } from "~/lib/inbox-groups";

/**
 * An email address box that suggests groups, members and mailing list addresses as a name or address
 * is typed (the inbox's /admin/inbox/recipients). Choosing one fills in its address, or a group's
 * name; any other address can still be typed. It posts that as `name`. `groups={false}` leaves
 * groups out.
 */
export function RecipientInput({ id, name, defaultValue = "", invalid, describedBy, groups = true }: {
  id: string;
  name: string;
  defaultValue?: string;
  invalid?: boolean;
  describedBy?: string;
  groups?: boolean;
}) {
  const fetcher = useFetcher<{ recipients: (Recipient | GroupRecipient)[] }>();
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const suggestions = open && value.trim() ? (fetcher.data?.recipients ?? []) : [];

  useEffect(() => () => clearTimeout(timer.current), []);

  function search(text: string) {
    clearTimeout(timer.current);
    setActive(-1);
    if (!text.trim()) return;
    // Waits for a pause in typing, so each key doesn't ask the server.
    timer.current = setTimeout(() => fetcher.load(`/admin/inbox/recipients?q=${encodeURIComponent(text.trim())}${groups ? "" : "&groups=0"}`), 150);
  }

  function choose(r: Recipient | GroupRecipient) {
    setValue(r.source === "group" ? r.name : r.email);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="relative mt-1">
      <input
        id={id}
        name={name}
        // Not type="email": a group goes in by name. The server checks it.
        type="text"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={suggestions.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 && suggestions[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setOpen(true);
          search(event.target.value);
        }}
        onFocus={() => value.trim() && setOpen(true)}
        // A click on a suggestion lands before the list closes: see its onMouseDown.
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (!suggestions.length) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((i) => (i + 1) % suggestions.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
          } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            choose(suggestions[active]!);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
        className={inputClass}
      />
      {suggestions.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Suggestions"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-black/10 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-brand-0f1c1e">
          {suggestions.map((r, i) => (
            <li
              key={r.source === "group" ? `group:${r.name}` : r.email}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(r);
              }}
              onMouseEnter={() => setActive(i)}
              className={`mx-1 flex cursor-pointer items-baseline gap-2 rounded-lg px-3 py-1.5 ${i === active ? "bg-[#C2E7FF] text-[#001D35]" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate">
                {r.source === "group" ? <span className="font-medium">{r.name}</span> : r.name ? <><span className="font-medium">{r.name}</span> <span className="opacity-75">&lt;{r.email}&gt;</span></> : r.email}
              </span>
              <span className="shrink-0 text-xs opacity-70">{r.source === "group" ? `Group · ${peopleCount(r.people)}` : r.source === "member" ? "Member" : "Mailing list"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
