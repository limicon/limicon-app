import { useEffect, useRef } from "react";
import { data, Form, Link, useActionData, useNavigation } from "react-router";

import { AdminTagField } from "~/components/admin-tag-field";
import { FieldError, formatWhen, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { MentionText } from "~/components/mention-text";
import { MentionTextarea } from "~/components/mention-textarea";
import { DueDate, Responsible, SubjectSelect, taskStatus, TaskStatusMenu } from "~/components/task-ui";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { getTaskDiscussion } from "~/lib/discussions.server";
import { topicLabel } from "~/lib/inbox";
import { runTaskAction } from "~/lib/task-actions.server";
import { taskAccess, TASK_COMMENT_MAX, TASK_TITLE_MAX, todayIn } from "~/lib/tasks";
import { getTask, listComments, listTaskPeople, markTaskSeen } from "~/lib/tasks.server";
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

/** Comments and changes; status changes post to the list's action. */
export async function action({ context, request }: Route.ActionArgs) {
  const { db, viewer } = await viewerOf(context);
  const result = await runTaskAction(db, viewer, await request.formData());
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
  const commentForm = useRef<HTMLFormElement>(null);
  const editBox = useRef<HTMLDetailsElement>(null);
  const done = task.completedAt !== null;

  // Clears the comment box, and closes the edit box, once what they sent is saved.
  useEffect(() => {
    if (result?.ok && result.intent === "comment") commentForm.current?.reset();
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

      <section aria-labelledby="comments-heading">
        <h2 id="comments-heading" className="mb-3 text-xl font-semibold">Comments</h2>
        {comments.length === 0 ? (
          <p className="mb-4 opacity-75">No comments yet.</p>
        ) : (
          <ol className="mb-6 grid gap-3">
            {comments.map((c) => (
              <li key={c.id} className="rounded-lg border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-transparent">
                <p className="text-sm">
                  <span className="font-semibold">{c.authorName}</span>
                  <span className="opacity-75"> · {when(c.createdAt)}</span>
                  {c.onCompleting && <span className="ml-2 inline-block rounded-full bg-[#CDEBE3] px-2 py-0.5 text-xs font-semibold text-[#0F4A3C]">On completing</span>}
                </p>
                <MentionText body={c.body} mentions={c.mentions} className="mt-1 whitespace-pre-wrap" />
              </li>
            ))}
          </ol>
        )}
        <Form ref={commentForm} method="post" className="grid max-w-2xl gap-3">
          <input type="hidden" name="intent" value="comment" />
          <input type="hidden" name="taskId" value={task.id} />
          <MentionTextarea
            key={comments.length}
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
