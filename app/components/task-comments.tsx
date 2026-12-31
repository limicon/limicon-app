import { useEffect, useState } from "react";
import { useFetcher } from "react-router";

import { dangerButton, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { MentionText } from "~/components/mention-text";
import { MentionTextarea } from "~/components/mention-textarea";
import type { TagPerson } from "~/lib/mentions";
import type { TaskActionResult } from "~/lib/task-actions.server";
import { TASK_COMMENT_MAX, type Threaded } from "~/lib/tasks";
import type { TaskComment } from "~/lib/tasks.server";

type Shared = {
  taskId: string;
  viewerId: string;
  people: readonly TagPerson[];
  when: (d: Date | string) => string;
};

/** Takes every post here, so a comment works the same on the list and on its task's page. */
const ACTION = "/admin/tasks";

const small = "rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-black/5 dark:hover:bg-white/5";
const problemText = "text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]";

const problemOf = (f: { state: string; data?: TaskActionResult }) => (f.state === "idle" && f.data && !f.data.ok ? f.data.problem : null);

/** A comment on a task, the replies to it, and a reply box once someone presses Reply. */
export function TaskThread({ thread, ...shared }: Shared & { thread: Threaded<TaskComment> }) {
  const [replyTo, setReplyTo] = useState<{ to: TaskComment; round: number } | null>(null);
  const reply = (to: TaskComment) => setReplyTo((current) => ({ to, round: (current?.round ?? 0) + 1 }));
  return (
    <>
      <Comment comment={thread} replies={thread.replies.length} onReply={() => reply(thread)} {...shared} />
      {(thread.replies.length > 0 || replyTo) && (
        <ul className="mt-3 ml-2 grid gap-3 border-l-2 border-black/10 pl-4 sm:ml-6 dark:border-white/15" aria-label={`Replies to ${thread.authorName}`}>
          {thread.replies.map((r) => <li key={r.id}><Comment comment={r} onReply={() => reply(r)} {...shared} /></li>)}
          {replyTo && (
            <li><ReplyBox key={replyTo.round} to={replyTo.to} onClose={() => setReplyTo(null)} {...shared} /></li>
          )}
        </ul>
      )}
    </>
  );
}

/** Answers one comment, starting with its writer's tag. */
function ReplyBox({ to, taskId, viewerId, people, onClose }: Shared & { to: TaskComment; onClose: () => void }) {
  const fetcher = useFetcher<TaskActionResult>();
  const busy = fetcher.state !== "idle";
  const problem = problemOf(fetcher);
  // Nobody tags themselves, and someone who no longer has a role can't be tagged.
  const tagged = to.authorId === viewerId ? undefined : people.find((p) => p.id === to.authorId);

  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.ok) onClose();
  }, [fetcher.state, fetcher.data]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <fetcher.Form method="post" action={ACTION} className="grid max-w-2xl gap-3">
      <input type="hidden" name="intent" value="comment" />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="parentId" value={to.id} />
      <MentionTextarea
        id={`reply-${to.id}`}
        name="body"
        label={to.authorId === viewerId ? "Reply to your comment" : `Reply to ${to.authorName}`}
        canMentionEveryone={false}
        people={people}
        defaultValue={tagged ? `@${tagged.name} ` : ""}
        initialMentions={tagged ? [{ id: tagged.id, name: tagged.name }] : []}
        rows={2}
        maxLength={TASK_COMMENT_MAX}
        placeholder="Write a reply…"
        autoFocus
        className={inputClass}
      />
      {problem && <p role="alert" className={problemText}>{problem}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Posting…" : "Post reply"}</button>
        <button type="button" onClick={onClose} className={secondaryButton}>Cancel</button>
      </div>
    </fetcher.Form>
  );
}

/** One comment or reply, with Reply, and Edit and Delete on the viewer's own. */
function Comment({ comment: c, replies = 0, onReply, taskId, viewerId, people, when }: Shared & {
  comment: TaskComment;
  replies?: number;
  onReply: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const edit = useFetcher<TaskActionResult>();
  const remove = useFetcher<TaskActionResult>();
  const mine = c.authorId === viewerId;
  const saving = edit.state !== "idle";
  const removing = remove.state !== "idle";
  const problem = problemOf(remove) ?? (editing ? problemOf(edit) : null);

  useEffect(() => {
    if (edit.state === "idle" && edit.data?.ok) setEditing(false);
  }, [edit.state, edit.data]);

  return (
    <div>
      <p className="text-sm">
        <span className="font-semibold">{c.authorName}</span>
        <span className="opacity-75"> · {when(c.createdAt)}{c.editedAt && " · edited"}</span>
        {c.onCompleting && <span className="ml-2 inline-block rounded-full bg-[#CDEBE3] px-2 py-0.5 text-xs font-semibold text-[#0F4A3C]">On completing</span>}
      </p>
      {editing ? (
        <edit.Form method="post" action={ACTION} className="mt-2 grid max-w-2xl gap-3">
          <input type="hidden" name="intent" value="edit-comment" />
          <input type="hidden" name="taskId" value={taskId} />
          <input type="hidden" name="commentId" value={c.id} />
          <MentionTextarea
            id={`comment-${c.id}`}
            name="body"
            label="Your comment"
            canMentionEveryone={false}
            people={people}
            defaultValue={c.body}
            initialMentions={c.mentions}
            rows={3}
            maxLength={TASK_COMMENT_MAX}
            autoFocus
            className={inputClass}
          />
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={saving} className={primaryButton}>{saving ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => setEditing(false)} className={secondaryButton}>Cancel</button>
          </div>
        </edit.Form>
      ) : (
        <>
          <MentionText body={c.body} mentions={c.mentions} className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]" />
          <div className="mt-2 -ml-3 flex flex-wrap">
            <button type="button" onClick={onReply} aria-label={mine ? "Reply to your comment" : `Reply to ${c.authorName}`} className={small}>Reply</button>
            {mine && (
              <>
                <button type="button" onClick={() => setEditing(true)} aria-label="Edit your comment" className={small}>Edit</button>
                <remove.Form method="post" action={ACTION}>
                  <input type="hidden" name="intent" value="delete-comment" />
                  <input type="hidden" name="taskId" value={taskId} />
                  <input type="hidden" name="commentId" value={c.id} />
                  <ConfirmButton
                    message={`Delete your comment${replies ? " and the replies to it" : ""}? This can't be undone.`}
                    disabled={removing}
                    aria-label="Delete your comment"
                    className={dangerButton}
                  >
                    {removing ? "Deleting…" : "Delete"}
                  </ConfirmButton>
                </remove.Form>
              </>
            )}
          </div>
        </>
      )}
      {problem && <p role="alert" className={`mt-2 ${problemText}`}>{problem}</p>}
    </div>
  );
}
