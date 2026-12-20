import { useEffect, useId, useRef, type ReactNode } from "react";
import { Link, useFetcher, useLocation } from "react-router";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { PeoplePicker, PeopleSearch, personRow } from "~/components/people-search";
import { AdminTag, Avatar } from "~/components/profile-ui";
import { GROUP_NAME_MAX } from "~/lib/chats";

/** A chat pop-up. What's in it is made afresh each time it opens, so it starts empty. */
export function ChatDialog({ open, onClose, title, closeLabel = "Cancel", children }: {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel?: string;
  children: ReactNode;
}) {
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
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      className="mx-auto mt-[10vh] max-h-[85vh] w-[min(28rem,calc(100%-2rem))] overflow-y-auto rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className={secondaryButton}>{closeLabel}</button>
      </div>
      {open && children}
    </dialog>
  );
}

/** Finds a member by name to start a chat with. Choosing one opens the chat. */
export function NewChatDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <ChatDialog open={open} onClose={onClose} title="New chat">
      <PeopleSearch label="To">
        {(person) => (
          <Link to={`/members/chats/${person.id}`} onClick={onClose} className={personRow}>
            <Avatar name={person.name} avatarKey={person.avatarKey} className="size-9 text-sm" />
            <span className="font-medium">{person.name}{person.isAdmin && <AdminTag />}</span>
          </Link>
        )}
      </PeopleSearch>
    </ChatDialog>
  );
}

/** Names a group and chooses who's in it. Starting it opens it. */
export function NewGroupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <ChatDialog open={open} onClose={onClose} title="New group chat">
      <NewGroupForm onStarted={onClose} />
    </ChatDialog>
  );
}

function NewGroupForm({ onStarted }: { onStarted: () => void }) {
  const fetcher = useFetcher<{ ok: false; problem: string }>();
  const id = useId();
  const busy = fetcher.state !== "idle";
  const problem = !busy && fetcher.data ? fetcher.data.problem : null;
  // Starting a group opens its page. The menu this can be opened from stays on every page.
  const { pathname } = useLocation();
  const from = useRef(pathname);
  useEffect(() => {
    if (pathname !== from.current) onStarted();
  }, [pathname, onStarted]);

  return (
    <fetcher.Form method="post" action="/members/chats">
      <label htmlFor={`${id}-name`} className="mt-4 block font-medium">Group name</label>
      <input id={`${id}-name`} name="name" required maxLength={GROUP_NAME_MAX} autoComplete="off" className={`${inputClass} mt-1`} />
      <PeoplePicker label="Add people" />
      {problem && <p role="alert" className="mt-3 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
      <button type="submit" disabled={busy} className={`${primaryButton} mt-4`}>{busy ? "Starting…" : "Start group chat"}</button>
    </fetcher.Form>
  );
}
