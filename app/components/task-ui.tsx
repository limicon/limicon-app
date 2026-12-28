import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { MentionTextarea } from "~/components/mention-textarea";
import { CONTACT_SUBJECTS } from "~/lib/contact";
import { TEAM_TAGS, type Mention, type TagPerson } from "~/lib/mentions";
import type { AdminTeam } from "~/lib/admin-roles";
import { dueState, formatDay, TASK_COMMENT_MAX, taskOwners } from "~/lib/tasks";

export type TaskStatus = "open" | "in_progress" | "completed";

const statusStyle: Record<TaskStatus, { label: string; className: string }> = {
  open: { label: "Open", className: "border-[#1E7B5C] bg-[#CDEBE3] text-[#0F4A3C]" },
  in_progress: { label: "In progress", className: "border-[#B88A00] bg-[#FCE8B2] text-[#5A3612]" },
  completed: { label: "Completed", className: "border-[#B3261E] bg-[#F9DEDC] text-[#8C1D18]" },
};

/** A task form's Subject menu: the contact form's subjects, which color the task's row on the list. */
export function SubjectSelect({ id, initial = null }: { id: string; initial?: string | null }) {
  return (
    <select id={id} name="topic" defaultValue={initial ?? ""} className={`${inputClass} mt-1`}>
      <option value="">No subject</option>
      {CONTACT_SUBJECTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
    </select>
  );
}

/** A task's status, from its row. */
export const taskStatus = (task: { completedAt: Date | string | null; inProgress: boolean }): TaskStatus =>
  task.completedAt ? "completed" : task.inProgress ? "in_progress" : "open";

/**
 * A task's status menu: Open (green), In progress (yellow) or Completed (red). Choosing Open or
 * In progress saves at once. Choosing Completed doesn't complete the task yet: it opens a box
 * asking for any last comments, so a stray choice changes nothing. Saving there moves the task to
 * Completed for everyone on it; Cancel or Escape leaves it as it was.
 */
export function TaskStatusMenu({ taskId, title, people, status, disabled = false }: {
  taskId: string;
  title: string;
  people: readonly TagPerson[];
  status: TaskStatus;
  disabled?: boolean;
}) {
  const fetcher = useFetcher<{ ok: boolean; problem?: string }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  const busy = fetcher.state !== "idle";
  // Shows the choice at once, before the server answers.
  const pending = fetcher.formData;
  const shown: TaskStatus = confirming
    ? "completed"
    : pending?.get("intent") === "complete"
      ? "completed"
      : pending?.get("intent") === "status"
        ? (pending.get("status") as TaskStatus)
        : status;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (confirming && !el.open) el.showModal();
    else if (!confirming && el.open) el.close();
  }, [confirming]);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) setConfirming(false);
  }, [fetcher.state, fetcher.data]);

  return (
    <>
      <select
        value={shown}
        disabled={disabled}
        aria-label={`Status of ${title}`}
        onChange={(event) => {
          const next = event.target.value as TaskStatus;
          if (next === "completed") setConfirming(true);
          else void fetcher.submit({ intent: "status", taskId, status: next }, { method: "post", action: "/admin/tasks" });
        }}
        className={`relative z-10 rounded-full border px-2 py-1 text-xs font-semibold ${statusStyle[shown].className}`}
      >
        {(Object.keys(statusStyle) as TaskStatus[]).map((key) => (
          <option key={key} value={key} className="bg-white text-brand-15383f">{statusStyle[key].label}</option>
        ))}
      </select>
      {fetcher.data?.problem && !confirming && <span role="alert" className="block text-xs font-medium text-[#B3261E] dark:text-[#F2B8B5]">{fetcher.data.problem}</span>}
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        className="m-auto w-[min(32rem,calc(100%-2rem))] rounded-lg p-6 text-left text-base font-normal backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
        onCancel={(event) => {
          event.preventDefault();
          setConfirming(false);
        }}
      >
        <fetcher.Form method="post" action="/admin/tasks">
          <input type="hidden" name="intent" value="complete" />
          <input type="hidden" name="taskId" value={taskId} />
          <h2 id={`${id}-title`} className="text-lg font-semibold">Complete this task?</h2>
          <p className="mt-2 text-sm">
            <span className="font-semibold">{title}</span> moves to Completed for everyone on it, dated today.
          </p>
          {confirming && (
            <div className="mt-4">
              <MentionTextarea
                id={`${id}-note`}
                name="note"
                label="Any additional comments about this task? (optional)"
                labelClassName="block text-sm font-medium"
                canMentionEveryone={false}
                people={people}
                rows={3}
                maxLength={TASK_COMMENT_MAX}
                placeholder="Type @ and a name, or a team such as @Tech Team"
                autoFocus
                className={`${inputClass} mt-1`}
              />
            </div>
          )}
          {fetcher.data?.problem && <p role="alert" className="mt-3 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{fetcher.data.problem}</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save and complete"}</button>
            <button type="button" onClick={() => setConfirming(false)} className={secondaryButton}>Cancel</button>
          </div>
        </fetcher.Form>
      </dialog>
    </>
  );
}

/** A due date, marked when it's today or past. */
export function DueDate({ dueOn, today, done = false }: { dueOn: string | null; today: string; done?: boolean }) {
  if (!dueOn) return <span className="opacity-75">—</span>;
  const state = done ? "later" : dueState(dueOn, today);
  const tone = state === "overdue" ? "font-semibold text-[#B3261E] dark:text-[#F2B8B5]" : state === "today" ? "font-semibold text-[#8A4B0F] dark:text-[#F9DCBD]" : "";
  return (
    <span className={tone}>
      {formatDay(dueOn)}
      {state === "overdue" && <span className="block text-xs">Overdue</span>}
      {state === "today" && <span className="block text-xs">Due today</span>}
    </span>
  );
}

/** Who is responsible, teams first, or that nobody is yet. */
export function Responsible({ people, teams, viewer, everyone }: {
  people: readonly Mention[];
  teams: readonly string[];
  viewer: string;
  /** Everyone with a role and their teams, so naming all of a team's people reads as the team. */
  everyone: readonly TagPerson[];
}) {
  const owners = taskOwners({ people, teams }, everyone.map((p) => ({ id: p.id, teams: p.teams ?? [] })));
  const names = [...TEAM_TAGS.filter((t) => owners.teams.includes(t.id as AdminTeam)).map((t) => t.name), ...owners.people.map((p) => (p.id === viewer ? "You" : p.name))];
  if (!names.length) return <span className="italic opacity-75">Not assigned</span>;
  return <>{names.join(", ")}</>;
}
