import { data, Link } from "react-router";

import { formatWhen } from "~/components/admin-ui";
import { MentionText } from "~/components/mention-text";
import { DueDate, Responsible, taskStatus, TaskStatusMenu } from "~/components/task-ui";
import { servicesContext } from "~/context";
import { runTaskAction } from "~/lib/task-actions.server";
import { taskAccess, todayIn } from "~/lib/tasks";
import { listTaggedComments, listTaskPeople, listTasks } from "~/lib/tasks.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/tasks";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Tasks · Admin · Limicon" }];
}

async function viewerOf(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  return { db: services.db(), viewer: { id: services.viewer!.userId, ...taskAccess(await services.privileges()) } };
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, viewer } = await viewerOf(context);
  const all = viewer.isAdmin && new URL(request.url).searchParams.get("all") === "1";
  const [{ zone }, tasks, people, tagged] = await Promise.all([
    getViewerZone(db, viewer.id, request.headers.get("Cookie")),
    listTasks(db, viewer, all),
    listTaskPeople(db),
    all ? [] : listTaggedComments(db, viewer.id),
  ]);
  return { viewerId: viewer.id, isAdmin: viewer.isAdmin, all, zone, today: todayIn(zone), people, ...tasks, tagged };
}

/** Status changes from the list; each task's own page posts its status changes here too. */
export async function action({ context, request }: Route.ActionArgs) {
  const { db, viewer } = await viewerOf(context);
  const result = await runTaskAction(db, viewer, await request.formData());
  return result.ok ? result : data(result, { status: 400 });
}

/**
 * Each person's to-do list (docs/feature-admin-console.md → Tasks): the open tasks they're
 * responsible for, newest first, completed ones folded away underneath, and the comments that tag
 * them. Admins can switch to every task.
 */
export default function TasksPage({ loaderData }: Route.ComponentProps) {
  const { viewerId, isAdmin, all, zone, today, people, open, completed, tagged } = loaderData;
  const day = (d: Date | string) => formatWhen(d, { dateStyle: "medium", timeZone: zone });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-semibold">{all ? "All tasks" : "My tasks"}</h1>
        <Link to="/admin/tasks/new" className="inline-flex items-center gap-2 rounded-2xl bg-[#C2E7FF] px-5 py-3 font-semibold text-[#001D35] shadow-sm hover:shadow-md">
          <span aria-hidden="true">+</span> New task
        </Link>
      </div>

      <p className="mb-4 rounded-lg bg-black/5 px-4 py-2 text-sm dark:bg-white/10">
        {all ? (
          <>Showing every task. <Link to="/admin/tasks" className="font-semibold underline">Show only mine</Link></>
        ) : (
          <>
            Showing the tasks you're responsible for.
            {isAdmin && <> <Link to="/admin/tasks?all=1" className="font-semibold underline">View all tasks</Link></>}
          </>
        )}
      </p>

      <h2 className="mb-2 text-xl font-semibold">Open <span className="text-base font-normal opacity-75">({open.length})</span></h2>
      {open.length === 0 ? (
        <p className="mb-6 rounded-lg border border-black/10 bg-[#EEF6FB] px-4 py-6 text-center opacity-80 dark:border-white/10 dark:bg-transparent">
          {all ? "No open tasks." : "Nothing on your list. Tasks you're made responsible for, and emails you flag in the inbox, show up here."}
        </p>
      ) : (
        <TaskTable>
          <thead className="border-b border-black/10 text-xs tracking-wide uppercase opacity-80 dark:border-white/10">
            <tr>
              <th scope="col" className="w-32 py-2 pl-3">Status</th>
              <th scope="col" className="py-2 pr-4">Task</th>
              <th scope="col" className="w-44 py-2 pr-4">Responsible</th>
              <th scope="col" className="w-28 py-2 pr-4">Opened</th>
              <th scope="col" className="w-28 py-2 pr-4">Due</th>
            </tr>
          </thead>
          <tbody>
            {open.map((t) => (
              <tr key={t.id} className="relative border-b border-black/5 bg-white last:border-0 hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.3)] dark:border-white/5 dark:bg-white/5">
                <td className="py-2 pl-3 align-top">
                  <TaskStatusMenu taskId={t.id} title={t.title} people={people} status={taskStatus(t)} />
                </td>
                <TaskCell task={t} />
                <td className="py-2.5 pr-4 align-top"><Responsible people={t.people} viewer={viewerId} /></td>
                <td className="py-2.5 pr-4 align-top whitespace-nowrap">{day(t.openedAt)}</td>
                <td className="py-2.5 pr-4 align-top whitespace-nowrap"><DueDate dueOn={t.dueOn} today={today} /></td>
              </tr>
            ))}
          </tbody>
        </TaskTable>
      )}

      <details className="mt-6 rounded-lg border border-black/10 dark:border-white/10">
        <summary className="cursor-pointer rounded-lg px-4 py-3 text-lg font-semibold hover:bg-black/5 dark:hover:bg-white/5">
          Completed <span className="text-base font-normal opacity-75">({completed.length})</span>
        </summary>
        {completed.length === 0 ? (
          <p className="px-4 pb-4 opacity-75">No completed tasks yet.</p>
        ) : (
          <div className="px-2 pb-2">
            <TaskTable>
              <thead className="border-b border-black/10 text-xs tracking-wide uppercase opacity-80 dark:border-white/10">
                <tr>
                  <th scope="col" className="w-32 py-2 pl-3">Status</th>
                  <th scope="col" className="py-2 pr-4">Task</th>
                  <th scope="col" className="w-40 py-2 pr-4">Responsible</th>
                  <th scope="col" className="w-28 py-2 pr-4">Opened</th>
                  <th scope="col" className="w-40 py-2 pr-4">Completed</th>
                </tr>
              </thead>
              <tbody>
                {completed.map((t) => (
                  <tr key={t.id} className="relative border-b border-black/5 last:border-0 dark:border-white/5">
                    <td className="py-2 pl-3 align-top">
                      <TaskStatusMenu taskId={t.id} title={t.title} people={people} status="completed" />
                    </td>
                    <TaskCell task={t} done />
                    <td className="py-2.5 pr-4 align-top"><Responsible people={t.people} viewer={viewerId} /></td>
                    <td className="py-2.5 pr-4 align-top whitespace-nowrap">{day(t.openedAt)}</td>
                    <td className="py-2.5 pr-4 align-top">
                      {day(t.completedAt!)}
                      {t.completedByName && <span className="block text-xs opacity-75">by {t.completedByName}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TaskTable>
          </div>
        )}
      </details>

      {!all && (
        <section aria-labelledby="tagged-heading" className="mt-10">
          <h2 id="tagged-heading" className="text-xl font-semibold">Tagged in comments</h2>
          <p className="mb-3 text-sm opacity-80">Comments that tag you. These aren't on your list unless you're responsible for the task too.</p>
          {tagged.length === 0 ? (
            <p className="opacity-75">Nobody has tagged you in a comment.</p>
          ) : (
            <ul className="grid gap-3">
              {tagged.map((c) => (
                <li key={c.id} className="rounded-lg border border-black/10 bg-[#EEF6FB] p-4 dark:border-white/10 dark:bg-transparent">
                  <p className="text-sm">
                    <span className="font-semibold">{c.authorName}</span> on{" "}
                    <Link to={`/admin/tasks/${c.taskId}`} className="font-semibold underline">{c.taskTitle}</Link>
                    {c.taskCompleted && <span className="opacity-75"> (completed)</span>}
                    <span className="opacity-75"> · {day(c.createdAt)}</span>
                  </p>
                  <MentionText body={c.body} mentions={c.mentions} className="mt-1 whitespace-pre-wrap" />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

function TaskTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-black/10 bg-[#EEF6FB] dark:border-white/10 dark:bg-transparent">
      <table className="w-full min-w-[42rem] table-fixed text-left text-sm">{children}</table>
    </div>
  );
}

/** The task's name, linking to its page over the whole row, with the email's subject and comment count under it. */
function TaskCell({ task, done = false }: { task: { id: string; title: string; emailSubject: string | null; comments: number }; done?: boolean }) {
  return (
    <td className="py-2.5 pr-4 align-top">
      <Link to={`/admin/tasks/${task.id}`} className={`font-semibold after:absolute after:inset-0 ${done ? "opacity-80" : ""}`}>
        {task.title}
      </Link>
      {(task.emailSubject || task.comments > 0) && (
        <span className="mt-0.5 block truncate text-xs opacity-75">
          {task.emailSubject && <>“{task.emailSubject}”</>}
          {task.emailSubject && task.comments > 0 && " · "}
          {task.comments > 0 && `${task.comments} ${task.comments === 1 ? "comment" : "comments"}`}
        </span>
      )}
    </td>
  );
}
