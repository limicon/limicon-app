import { data, Form, Link, redirect, useNavigation } from "react-router";

import { AdminTagField } from "~/components/admin-tag-field";
import { FieldError, formatWhen, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { MentionTextarea } from "~/components/mention-textarea";
import { SubjectSelect } from "~/components/task-ui";
import { servicesContext } from "~/context";
import { checkComment, checkTaskForm, TASK_COMMENT_MAX, TASK_TITLE_MAX } from "~/lib/tasks";
import { createTask, listTaskPeople, resolveTaskMentions } from "~/lib/tasks.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/tasks-new";

export function meta({}: Route.MetaArgs) {
  return [{ title: "New task · Tasks · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const [{ zone }, people] = await Promise.all([getViewerZone(db, viewer, request.headers.get("Cookie")), listTaskPeople(db)]);
  return { people, opened: formatWhen(new Date(), { dateStyle: "medium", timeZone: zone }) };
}

/** Adds the task, opened now, and goes back to the list. Anyone with a role can add one. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const form = await request.formData();
  const people = await listTaskPeople(db);
  const checked = checkTaskForm(form, new Set(people.map((p) => p.id)), viewer);
  const comment = checkComment(typeof form.get("comment") === "string" ? (form.get("comment") as string) : "", true);
  if (!checked.ok || !comment.ok) {
    return data({ errors: { ...(checked.ok ? {} : checked.errors), ...(comment.ok ? {} : { comment: comment.error }) } }, { status: 400 });
  }
  const mentions = resolveTaskMentions(comment.body, form.getAll("mention").filter((v): v is string => typeof v === "string"), people);
  await createTask(db, viewer, checked.task, { body: comment.body, mentions });
  return redirect("/admin/tasks");
}

/** The New task form: its name, an optional subject, who's responsible, an optional due date and a first comment. */
export default function NewTaskPage({ loaderData, actionData }: Route.ComponentProps) {
  const { people, opened } = loaderData;
  const errors: Partial<Record<"title" | "dueOn" | "comment", string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === "submitting";
  return (
    <>
      <p className="mb-2 text-sm"><Link to="/admin/tasks" className="underline">← Tasks</Link></p>
      <h1 className="mb-6 text-3xl font-semibold">New task</h1>
      <Form method="post" className="grid max-w-2xl gap-6">
        <div>
          <label htmlFor="task-title" className="block font-medium">Task</label>
          <input
            id="task-title"
            name="title"
            required
            maxLength={TASK_TITLE_MAX}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={errors.title ? "task-title-error" : undefined}
            className={`${inputClass} mt-1`}
          />
          <FieldError id="task-title-error" message={errors.title} />
        </div>

        <div className="max-w-sm">
          <label htmlFor="task-subject" className="block font-medium">Subject <span className="font-normal opacity-75">(optional)</span></label>
          <SubjectSelect id="task-subject" />
        </div>

        <div>
          <label htmlFor="task-people" className="block font-medium">Responsible</label>
          <p id="task-people-help" className="mb-2 text-sm opacity-80">
            Type a name and choose from the people with roles, or a team, such as Tech Team. It goes on each one's list, and on the list of anyone who joins the team later. Leave it empty to make it yours.
          </p>
          <AdminTagField
            id="task-people"
            name="person"
            admins={people}
            initial={[]}
            describedBy="task-people-help"
            placeholder="Type a name or a team"
            noMatch="Nobody with a role by that name."
            chosenLabel="People responsible"
          />
        </div>

        <div className="flex flex-wrap gap-6">
          <div>
            <span className="block font-medium">Opened</span>
            <span className="mt-1 block py-2">{opened}</span>
          </div>
          <div>
            <label htmlFor="task-due" className="block font-medium">Due date <span className="font-normal opacity-75">(optional)</span></label>
            <input
              id="task-due"
              name="dueOn"
              type="date"
              aria-invalid={errors.dueOn ? true : undefined}
              aria-describedby={errors.dueOn ? "task-due-error" : undefined}
              className={`${inputClass} mt-1 w-auto`}
            />
            <FieldError id="task-due-error" message={errors.dueOn} />
          </div>
        </div>

        <div>
          <MentionTextarea
            id="task-comment"
            name="comment"
            label={<>Comment <span className="font-normal opacity-75">(optional)</span></>}
            labelClassName="block font-medium"
            canMentionEveryone={false}
            people={people}
            rows={4}
            maxLength={TASK_COMMENT_MAX}
            placeholder="Type @ and a name, or a team such as @Tech Team"
            invalid={Boolean(errors.comment)}
            describedBy={errors.comment ? "task-comment-error" : undefined}
            className={`${inputClass} mt-1`}
          />
          <FieldError id="task-comment-error" message={errors.comment} />
        </div>

        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Adding…" : "Add task"}</button>
          <Link to="/admin/tasks" className={secondaryButton}>Cancel</Link>
        </div>
      </Form>
    </>
  );
}
