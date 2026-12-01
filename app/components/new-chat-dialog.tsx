import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";

import { inputClass, secondaryButton } from "~/components/admin-ui";
import { Avatar } from "~/components/profile-ui";
import type { ChatPerson } from "~/lib/chats.server";

/** Finds a member by name to start a chat with. Choosing one opens the chat. */
export function NewChatDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [query, setQuery] = useState("");
  // What was found, and the words it was found for, so a search still running never says "no one".
  const [found, setFound] = useState<{ query: string; people: ChatPerson[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const words = query.trim();

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setQuery("");
      setFound(null);
      el.showModal();
    } else if (!open && el.open) el.close();
  }, [open]);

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
        setFound({ query: words, people: ((await response.json()) as { people: ChatPerson[] }).people });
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
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="mx-auto mt-[10vh] w-[min(28rem,calc(100%-2rem))] rounded-lg p-6 text-[#15383F] backdrop:bg-black/50 dark:bg-[#12201F] dark:text-[#E3EEF0]"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-semibold">New chat</h2>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
      </div>
      <label htmlFor={`${id}-to`} className="mt-4 block font-medium">To</label>
      <input
        id={`${id}-to`}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Type a member's name"
        autoComplete="off"
        className={`${inputClass} mt-1`}
      />
      <div aria-live="polite" className="mt-3 min-h-48">
        {failed && <p>We couldn't search. Please try again.</p>}
        {!failed && found && found.query === words && found.people.length === 0 && (
          <p>No one by that name takes private messages.</p>
        )}
        {!failed && found && found.people.length > 0 && (
          <ul>
            {found.people.map((person) => (
              <li key={person.id}>
                <Link
                  to={`/members/chats/${person.id}`}
                  onClick={onClose}
                  className="flex items-center gap-3 rounded px-2 py-2 hover:bg-[#E1EEF0] dark:hover:bg-[#1C3238]"
                >
                  <Avatar name={person.name} avatarKey={person.avatarKey} className="size-9 text-sm" />
                  <span className="font-medium">{person.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
