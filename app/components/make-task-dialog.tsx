import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { AdminTagField } from "~/components/admin-tag-field";
import { card, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import type { TagPerson } from "~/lib/mentions";
import { TASK_TITLE_MAX } from "~/lib/tasks";

/**
 * Makes a task from a post or comment in Discussions. Its words are suggested beside an empty box;
 * the arrow between them puts them in the box, to change or keep, or the viewer types their own.
 */
export function MakeTaskDialog({ id, kind, suggestion, people, onClose }: {
  id: string;
  kind: "post" | "comment";
  /** Empty when the post or comment is only a picture. */
  suggestion: string;
  people: readonly TagPerson[];
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ ok: true } | { ok: false; problem: string }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState("");
  const field = useId();
  const busy = fetcher.state !== "idle";
  const problem = !busy && fetcher.data && !fetcher.data.ok ? fetcher.data.problem : null;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    box.current?.focus();
  }, []);
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onClose();
  }, [fetcher.state, fetcher.data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // On a screen it fits, the list of names may run past its edge; on a smaller one it scrolls.
    <dialog
      ref={dialog}
      aria-labelledby={`${field}-heading`}
      className="m-auto w-[min(44rem,calc(100%-2rem))] rounded-lg bg-white p-6 text-left backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0 sm:[@media(min-height:40rem)]:overflow-visible"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <fetcher.Form method="post" action="/admin/discussions" className="grid gap-5">
        <input type="hidden" name="intent" value="task" />
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={id} />
        <div>
          <h2 id={`${field}-heading`} className="text-lg font-semibold">Make a task</h2>
          <p className="mt-1 text-sm">{suggestion ? "Press the arrow to use the suggested text, or type your own. " : ""}Every admin can see tasks, Tech Team included.</p>
        </div>

        <div className={`grid gap-3 ${suggestion ? "sm:grid-cols-[1fr_auto_1fr]" : ""}`}>
          {suggestion && (
            <>
              <div className="flex min-w-0 flex-col">
                <p id={`${field}-suggested`} className="text-sm font-medium">Suggested text</p>
                <p aria-labelledby={`${field}-suggested`} className={`${card} mt-1 max-h-40 flex-1 overflow-y-auto p-3 text-sm [overflow-wrap:anywhere]`}>{suggestion}</p>
              </div>
              <button
                type="button"
                title="Use the suggested text"
                aria-label="Use the suggested text"
                onClick={() => {
                  setTitle(suggestion);
                  box.current?.focus();
                }}
                className={`${secondaryButton} self-center justify-self-center text-lg leading-none sm:mt-6`}
              >
                <span aria-hidden="true" className="block max-sm:rotate-90">→</span>
              </button>
            </>
          )}
          <div className="min-w-0">
            <label htmlFor={`${field}-title`} className="block text-sm font-medium">Task</label>
            <textarea ref={box} id={`${field}-title`} name="title" required rows={4} maxLength={TASK_TITLE_MAX} value={title} onChange={(event) => setTitle(event.target.value)}
              placeholder="What needs doing?" className={`${inputClass} mt-1`} />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={`${field}-people`} className="block text-sm font-medium">Responsible</label>
            <p id={`${field}-people-help`} className="mb-1 text-xs opacity-80">Leave it empty to make it yours.</p>
            <AdminTagField id={`${field}-people`} name="person" admins={people} initial={[]} describedBy={`${field}-people-help`}
              placeholder="Type a name, or Organizing Team" noMatch="Nobody with a role by that name." chosenLabel="People responsible" />
          </div>
          <div>
            <label htmlFor={`${field}-due`} className="block text-sm font-medium">Due date</label>
            <p className="mb-1 text-xs opacity-80">Optional.</p>
            <input id={`${field}-due`} name="dueOn" type="date" className={`${inputClass} w-auto`} />
          </div>
        </div>

        {problem && <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy || !title.trim()} className={primaryButton}>{busy ? "Making…" : "Make task"}</button>
          <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
        </div>
      </fetcher.Form>
    </dialog>
  );
}
