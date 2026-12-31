/**
 * The Tasks pages' form posts (docs/feature-admin-console.md → Tasks), shared by the list and a
 * task's own page so both complete, reopen and comment the same way.
 */
import { isUuid } from "./uuid";
import type { Db } from "./db.server";
import { checkComment, checkTaskForm, type TaskErrors } from "./tasks";
import {
  addComment,
  completeTask,
  deleteComment,
  deleteTask,
  editComment,
  listTaskPeople,
  resolveTaskMentions,
  setTaskStatus,
  updateTask,
  type TaskViewer,
} from "./tasks.server";

export type TaskActionResult =
  | { ok: true; intent: string }
  | { ok: false; intent: string; problem?: string; errors?: TaskErrors };

const words = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

const postedIds = (form: FormData, name: string) => form.getAll(name).filter((v): v is string => typeof v === "string");

const GONE = "That task has changed or isn't yours to change. Reload the page to see it now.";

const COMMENT_GONE = "That comment has been deleted or isn't yours to change. Reload the page to see the task now.";

const REPLY_GONE = "That comment isn't here any more, so your reply wasn't posted.";

/**
 * Runs one task post: `complete`, `status`, `comment`, `update` or `delete`, each naming its
 * `taskId` (a `comment` with a `parentId` is a reply), or `edit-comment` or `delete-comment`, naming a `commentId` too.
 */
export async function runTaskAction(db: Db, viewer: TaskViewer, form: FormData): Promise<TaskActionResult> {
  const intent = words(form, "intent");
  const taskId = form.get("taskId");
  if (!isUuid(taskId)) return { ok: false, intent, problem: "Unknown task." };
  switch (intent) {
    case "complete": {
      const note = checkComment(words(form, "note"), true);
      if (!note.ok) return { ok: false, intent, problem: note.error };
      const mentions = note.body ? resolveTaskMentions(note.body, postedIds(form, "mention"), await listTaskPeople(db)) : [];
      return (await completeTask(db, taskId, viewer, { body: note.body, mentions })) ? { ok: true, intent } : { ok: false, intent, problem: GONE };
    }
    case "status": {
      const status = words(form, "status");
      if (status !== "open" && status !== "in_progress") return { ok: false, intent, problem: "Unknown status." };
      return (await setTaskStatus(db, taskId, viewer, status)) ? { ok: true, intent } : { ok: false, intent, problem: GONE };
    }
    case "comment": {
      const parentId = form.get("parentId");
      if (parentId !== null && !isUuid(parentId)) return { ok: false, intent, problem: "Unknown comment." };
      const comment = checkComment(words(form, "body"));
      if (!comment.ok) return { ok: false, intent, problem: comment.error };
      const mentions = resolveTaskMentions(comment.body, postedIds(form, "mention"), await listTaskPeople(db));
      return (await addComment(db, taskId, viewer, comment.body, mentions, parentId)) ? { ok: true, intent } : { ok: false, intent, problem: parentId ? REPLY_GONE : GONE };
    }
    case "update": {
      const people = await listTaskPeople(db);
      const checked = checkTaskForm(form, new Set(people.map((p) => p.id)), viewer.id);
      if (!checked.ok) return { ok: false, intent, errors: checked.errors };
      return (await updateTask(db, taskId, viewer, checked.task)) ? { ok: true, intent } : { ok: false, intent, problem: GONE };
    }
    case "delete":
      return (await deleteTask(db, taskId, viewer)) ? { ok: true, intent } : { ok: false, intent, problem: GONE };
    case "edit-comment": {
      const commentId = form.get("commentId");
      if (!isUuid(commentId)) return { ok: false, intent, problem: "Unknown comment." };
      const comment = checkComment(words(form, "body"));
      if (!comment.ok) return { ok: false, intent, problem: comment.error };
      const mentions = resolveTaskMentions(comment.body, postedIds(form, "mention"), await listTaskPeople(db));
      return (await editComment(db, taskId, commentId, viewer, comment.body, mentions)) ? { ok: true, intent } : { ok: false, intent, problem: COMMENT_GONE };
    }
    case "delete-comment": {
      const commentId = form.get("commentId");
      if (!isUuid(commentId)) return { ok: false, intent, problem: "Unknown comment." };
      return (await deleteComment(db, taskId, commentId, viewer)) ? { ok: true, intent } : { ok: false, intent, problem: COMMENT_GONE };
    }
    default:
      return { ok: false, intent, problem: "Unknown action." };
  }
}
