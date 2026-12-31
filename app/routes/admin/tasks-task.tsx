import { useEffect, useRef, useState } from "react";
import { data, Form, Link, redirect, useActionData, useFetcher, useNavigation } from "react-router";

import { AdminTagField } from "~/components/admin-tag-field";
import { dangerButton, FieldError, formatWhen, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { LinkedText } from "~/components/linked-text";
import { MentionText } from "~/components/mention-text";
import { MentionTextarea } from "~/components/mention-textarea";
import { DueDate, Responsible, SubjectSelect, taskStatus, TaskStatusMenu } from "~/components/task-ui";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { getTaskDiscussion } from "~/lib/discussions.server";
import { topicLabel } from "~/lib/inbox";
import type { TagPerson } from "~/lib/mentions";
import { runTaskAction } from "~/lib/task-actions.server";
import { taskAccess, TASK_COMMENT_MAX, TASK_TITLE_MAX, todayIn } from "~/lib/tasks";
import { getTask, listComments, listTaskPeople, markTaskSeen, type TaskComment } from "~/lib/tasks.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/tasks-task";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.task.title ?? "Task"} · Tasks · Admin · Limicon` }];
}

async function viewerOf(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  const privileges = await services.privileges();
  return { db: services.db(), viewer: { id: services.viewer!.userId, ...taskAccess(privileges) }, canDiscuss: privileges.has("organizing") };
}

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewer, canDiscuss } = await viewerOf(context);
  if (!isUuid(params.taskId)) throw data("No such task", { status: 404 });
  const task = await getTask(db, params.taskId, viewer);
  if (!task) throw data("No such task, or it isn't on your list.", { status: 404 });
  const [{ zone }, comments, people, discussedIn] = await Promise.all([
    getViewerZone(db, viewer.id, request.headers.get("Cookie")),
    listComments(db, task.id),
    listTaskPeople(db),
    canDiscuss ? getTaskDiscussion(db, task.id) : null,
  ]);
  if (task.unread || !task.seen) await markTaskSeen(db, task.id, viewer.id);
  return { viewerId: viewer.id, canInbox: viewer.canInbox, zone, today: todayIn(zone), task, comments, people, discussedIn };
}

/** Comments and changes; status changes post to the list's action. Deleting the task goes back to the list. */
export async function action({ context, request }: Route.ActionArgs) {
  const { db, viewer } = await viewerOf(context);
  const result = await runTaskAction(db, viewer, await request.formData());
  if (result.ok && result.intent === "delete") return redirect("/admin/tasks");
  return result.ok ? result : data(result, { status: 400 });
}

/** One task: its details, who's on it, its comments and a box to add one (docs/feature-admin-console.md → Tasks). */
export default function TaskPage({ loaderData }: Route.ComponentProps) {
  const { viewerId, canInbox, zone, today, task, comments, people, discussedIn } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const posting = navigation.state === "submitting" ? navigation.formData?.get("intent") : null;
  const when = (d: Date | string) => formatWhen(d, { dateStyle: "medium", timeStyle: "short", timeZone: zone });
  const day = (d: Date | string) => formatWhen(d, { dateStyle: "medium", timeZone: zone });
  // Counts comments posted here, so the box starts empty again after each, and only then.
  const [posted, setPosted] = useState(0);
  const editBox = useRef<HTMLDetailsElement>(null);
  const done = task.completedAt !== null;

  // Clears the comment box, and closes the edit box, once what they sent is saved.
  useEffect(() => {
    if (result?.ok && result.intent === "comment") setPosted((n) => n + 1);
    if (result?.ok && result.intent === "update" && editBox.current) editBox.current.open = false;
  }, [result]);

  const editErrors = result && !result.ok && result.intent === "update" ? (result.errors ?? {}) : {};

  return (
    <>
      <p className="mb-2 text-sm"><Link to="/admin/tasks" className="underline">← Tasks</Link></p>
      <div className="mb-4">
        <h1 className={`text-3xl font-semibold ${done ? "opacity-80" : ""}`}><LinkedText text={task.title} /></h1>
      </div>

      {result && !result.ok && result.problem && <Notice tone="problem">{result.problem}</Notice>}
      <dl className="mb-6 grid gap-x-8 gap-y-3 sm:grid-cols-[auto_1fr]">
        <dt className="font-medium">Status</dt>
        <dd>
          <TaskStatusMenu taskId={task.id} title={task.title} people={people} status={taskStatus(task)} disabled={!task.canWork} />
          {done && (
            <span className="ml-2 text-sm">
              {day(task.completedAt!)}{task.completedByName && <> by {task.completedByName}</>}
            </span>
          )}
        </dd>
        {task.topic && (
          <>
            <dt className="font-medium">Subject</dt>
            <dd>{topicLabel(task.topic)}</dd>
          </>
        )}
        <dt className="font-medium">Responsible</dt>
        <dd><Responsible people={task.people} teams={task.teams} viewer={viewerId} everyone={people} /></dd>
        <dt className="font-medium">Opened</dt>
        <dd>{day(task.openedAt)}</dd>
        <dt className="font-medium">Due</dt>
        <dd><DueDate dueOn={task.dueOn} today={today} done={done} /></dd>
        {discussedIn && (
          <>
            <dt className="font-medium">Made from</dt>
            <dd><Link to={`/admin/discussions?post=${discussedIn}`} className="font-semibold underline">A post in Discussions</Link></dd>
          </>
        )}
        {task.emailSubject && (
          <>
            <dt className="font-medium">Email</dt>
            <dd>
              {canInbox && task.threadId ? (
                <Link to={`/admin/inbox/${task.threadId}`} className="font-semibold underline">{task.emailSubject}</Link>
              ) : (
                task.emailSubject
              )}
            </dd>
          </>
        )}
      </dl>

      {task.canWork && (
        <details ref={editBox} className="mb-8 rounded-lg border border-black/10 dark:border-white/10" open={Object.keys(editErrors).length > 0}>
          <summary className="cursor-pointer rounded-lg px-4 py-2 font-semibold hover:bg-black/5 dark:hover:bg-white/5">Edit task</summary>
          <Form method="post" className="grid gap-5 px-4 pt-2 pb-4">
            <input type="hidden" name="intent" value="update" />
            <input type="hidden" name="taskId" value={task.id} />
            <div>
              <label htmlFor="edit-title" className="block font-medium">Task</label>
              <input
                id="edit-title"
                name="title"
                required
                maxLength={TASK_TITLE_MAX}
                defaultValue={task.title}
                aria-invalid={editErrors.title ? true : undefined}
                aria-describedby={editErrors.title ? "edit-title-error" : undefined}
                className={`${inputClass} mt-1`}
              />
              <FieldError id="edit-title-error" message={editErrors.title} />
            </div>
            {/* An email's task goes by the email's subject. */}
            {!task.fromEmail && (
              <div className="max-w-sm">
                <label htmlFor="edit-subject" className="block font-medium">Subject <span className="font-normal opacity-75">(optional)</span></label>
                <SubjectSelect key={task.topic} id="edit-subject" initial={task.topic} />
              </div>
            )}
            <div>
              <label htmlFor="edit-people" className="block font-medium">Responsible</label>
              <p id="edit-people-help" className="mb-2 text-sm opacity-80">Everyone here has it on their list, and so does anyone who joins a team here later. Leave it empty to make it yours.</p>
              <AdminTagField
                key={[...task.teams, ...task.people.map((p) => p.id)].join()}
                id="edit-people"
                name="person"
                admins={people}
                initial={[...task.teams, ...task.people.map((p) => p.id)]}
                describedBy="edit-people-help"
                placeholder="Type a name or a team"
                noMatch="Nobody with a role by that name."
                chosenLabel="People responsible"
              />
            </div>
            <div>
              <label htmlFor="edit-due" className="block font-medium">Due date <span className="font-normal opacity-75">(optional)</span></label>
              <input
                id="edit-due"
                name="dueOn"
                type="date"
                defaultValue={task.dueOn ?? ""}
                aria-invalid={editErrors.dueOn ? true : undefined}
                aria-describedby={editErrors.dueOn ? "edit-due-error" : undefined}
                className={`${inputClass} mt-1 w-auto`}
              />
              <FieldError id="edit-due-error" message={editErrors.dueOn} />
            </div>
            <div>
              <button type="submit" disabled={posting === "update"} className={primaryButton}>{posting === "update" ? "Saving…" : "Save changes"}</button>
            </div>
          </Form>
        </details>
      )}
      {task.canWork && (
        <Form method="post" className="-mt-5 mb-8">
          <input type="hidden" name="intent" value="delete" />
          <input type="hidden" name="taskId" value={task.id} />
          <ConfirmButton
            message={`Delete “${task.title}” and its comments for everyone on it? This can't be undone.${task.fromEmail ? " The email stays in the inbox, without its flag." : ""}`}
            disabled={posting === "delete"}
            className={dangerButton}
          >
            {posting === "delete" ? "Deleting…" : "Delete task"}
          </ConfirmButton>
        </Form>
      )}

      <section aria-labelledby="comments-heading">
        <h2 id="comments-heading" className="mb-3 text-xl font-semibold">Comments</h2>
        {comments.length === 0 ? (
          <p className="mb-4 opacity-75">No comments yet.</p>
        ) : (
          <ol className="mb-6 grid gap-3">
            {comments.map((c) => (
              <Comment key={c.id} comment={c} taskId={task.id} mine={c.authorId === viewerId} people={people} when={when} />
            ))}
          </ol>
        )}
        <Form method="post" className="grid max-w-2xl gap-3">
          <input type="hidden" name="intent" value="comment" />
          <input type="hidden" name="taskId" value={task.id} />
          <MentionTextarea
            key={posted}
            id="task-comment"
            name="body"
            label="Add a comment"
            labelClassName="block font-medium"
            canMentionEveryone={false}
            people={people}
            rows={3}
            maxLength={TASK_COMMENT_MAX}
            placeholder="Type @ and a name, or a team such as @Tech Team. They'll see it under Tagged in comments."
            className={`${inputClass} mt-1`}
          />
          <div>
            <button type="submit" disabled={posting === "comment"} className={secondaryButton}>{posting === "comment" ? "Posting…" : "Post comment"}</button>
          </div>
        </Form>
      </section>
    </>
  );
}

/** One comment, with Edit and Delete on the viewer's own. */
function Comment({ comment: c, taskId, mine, people, when }: {
  comment: TaskComment;
  taskId: string;
  mine: boolean;
  people: readonly TagPerson[];
  when: (d: Date | string) => string;
}) {
  const [editing, setEditing] = useState(false);
  const edit = useFetcher<typeof action>();
  const remove = useFetcher<typeof action>();
  const saving = edit.state !== "idle";
  const removing = remove.state !== "idle";
  const problemOf = (f: typeof edit) => (f.state === "idle" && f.data && !f.data.ok ? f.data.problem : null);
  const problem = problemOf(remove) ?? (editing ? problemOf(edit) : null);

  useEffect(() => {
    if (edit.state === "idle" && edit.data?.ok) setEditing(false);
  }, [edit.state, edit.data]);

  return (
    <li className="rounded-lg border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-transparent">
      <p className="text-sm">
        <span className="font-semibold">{c.authorName}</span>
        <span className="opacity-75"> · {when(c.createdAt)}{c.editedAt && " · edited"}</span>
        {c.onCompleting && <span className="ml-2 inline-block rounded-full bg-[#CDEBE3] px-2 py-0.5 text-xs font-semibold text-[#0F4A3C]">On completing</span>}
      </p>
      {editing ? (
        <edit.Form method="post" className="mt-2 grid max-w-2xl gap-3">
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
          <MentionText body={c.body} mentions={c.mentions} className="mt-1 whitespace-pre-wrap" />
          {mine && (
            <div className="mt-2 -ml-3 flex flex-wrap">
              <button type="button" onClick={() => setEditing(true)} aria-label="Edit your comment" className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-black/5 dark:hover:bg-white/5">Edit</button>
              <remove.Form method="post">
                <input type="hidden" name="intent" value="delete-comment" />
                <input type="hidden" name="taskId" value={taskId} />
                <input type="hidden" name="commentId" value={c.id} />
                <ConfirmButton message="Delete your comment? This can't be undone." disabled={removing} aria-label="Delete your comment" className={dangerButton}>
                  {removing ? "Deleting…" : "Delete"}
                </ConfirmButton>
              </remove.Form>
            </div>
          )}
        </>
      )}
      {problem && <p role="alert" className="mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
    </li>
  );
}
