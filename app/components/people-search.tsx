import { useEffect, useId, useState, type ReactNode } from "react";

import { inputClass } from "~/components/admin-ui";
import { AdminTag, Avatar } from "~/components/profile-ui";
import type { FoundPerson } from "~/lib/chats.server";

/** Finds members who take private messages by name. `children` draws each one found. */
export function PeopleSearch({ label, children }: { label: string; children: (person: FoundPerson) => ReactNode }) {
  const id = useId();
  const [query, setQuery] = useState("");
  // What was found, and the words it was found for, so a search still running never says "no one".
  const [found, setFound] = useState<{ query: string; people: FoundPerson[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const words = query.trim();

  useEffect(() => {
    setFailed(false);
    if (!words) {
      setFound(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/members/chats/people?q=${encodeURIComponent(words)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`People: ${response.status}`);
        setFound({ query: words, people: ((await response.json()) as { people: FoundPerson[] }).people });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [words]);

  return (
    <>
      <label htmlFor={`${id}-to`} className="mt-4 block font-medium">{label}</label>
      <input
        id={`${id}-to`}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // Enter searches, which typing already does, rather than sending the form it's in.
          if (event.key === "Enter") event.preventDefault();
        }}
        placeholder="Type a member's name"
        autoComplete="off"
        className={`${inputClass} mt-1`}
      />
      <div aria-live="polite" className="mt-3 max-h-64 min-h-32 overflow-y-auto">
        {failed && <p>We couldn't search. Please try again.</p>}
        {!failed && found && found.query === words && found.people.length === 0 && (
          <p>No one by that name takes private messages.</p>
        )}
        {!failed && found && found.people.length > 0 && (
          <ul>{found.people.map((person) => <li key={person.id}>{children(person)}</li>)}</ul>
        )}
      </div>
    </>
  );
}

export const personRow = "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-brand-e1eef0 dark:hover:bg-brand-1c3238";

/** Chooses several members, each posted as `person`. `except` are already in the group. */
export function PeoplePicker({ label, except = [] }: { label: string; except?: string[] }) {
  const [chosen, setChosen] = useState<FoundPerson[]>([]);
  return (
    <div>
      {chosen.length > 0 && (
        <ul aria-label="Chosen" className="mt-4 flex flex-wrap gap-2">
          {chosen.map((person) => (
            <li key={person.id} className="flex items-center gap-1 rounded-full bg-brand-e1eef0 py-1 pr-1 pl-3 text-sm font-medium dark:bg-brand-1c3238">
              <input type="hidden" name="person" value={person.id} />
              {person.name}
              <button
                type="button"
                aria-label={`Take out ${person.name}`}
                onClick={() => setChosen((current) => current.filter((p) => p.id !== person.id))}
                className="grid size-6 place-items-center rounded-full hover:bg-black/10 dark:hover:bg-white/10"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <PeopleSearch label={label}>
        {(person) => {
          const inGroup = except.includes(person.id);
          const picked = chosen.some((p) => p.id === person.id);
          return (
            <button
              type="button"
              disabled={inGroup}
              aria-pressed={inGroup ? undefined : picked}
              onClick={() => setChosen((current) => (picked ? current.filter((p) => p.id !== person.id) : [...current, person]))}
              className={`${personRow} disabled:opacity-60`}
            >
              <Avatar name={person.name} avatarKey={person.avatarKey} className="size-9 text-sm" />
              <span className="min-w-0 flex-1 font-medium">{person.name}{person.isAdmin && <AdminTag />}</span>
              {inGroup ? <span className="text-sm">In the group</span> : picked && <span aria-hidden="true">✓</span>}
            </button>
          );
        }}
      </PeopleSearch>
    </div>
  );
}
