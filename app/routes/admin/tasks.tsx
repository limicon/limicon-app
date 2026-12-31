import { data, Link } from "react-router";

import { formatWhen, secondaryButton } from "~/components/admin-ui";
import { TaskThread } from "~/components/task-comments";
import { DueDate, Responsible, taskStatus, TaskStatusMenu } from "~/components/task-ui";
import { UrgentTasks } from "~/components/urgent-tasks";
import { useRowLink } from "~/components/use-row-link";
import { servicesContext } from "~/context";
import { runTaskAction } from "~/lib/task-actions.server";
import { topicLabel } from "~/lib/inbox";
import { subjectColor } from "~/lib/task-colors";
import { splitByOwner, taskAccess, todayIn } from "~/lib/tasks";
import { listTaggedThreads, listTaskPeople, listTasks, type TaskPerson, type TaskRow } from "~/lib/tasks.server";
import { listUrgent } from "~/lib/urgent.server";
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
  const { edition } = await context.get(servicesContext).membership();
  const [{ zone }, tasks, people, taggedThreads, urgent] = await Promise.all([
    getViewerZone(db, viewer.id, request.headers.get("Cookie")),
    listTasks(db, viewer, all),
    listTaskPeople(db),
    all ? [] : listTaggedThreads(db, viewer.id),
    viewer.isAdmin ? listUrgent(db, viewer.id, edition?.id ?? null) : null,
  ]);
  return { viewerId: viewer.id, isAdmin: viewer.isAdmin, all, zone, today: todayIn(zone), people, ...tasks, taggedThreads, urgent };
}

/** Status changes and comments from the list; each task's own page posts most of its own here too. */
export async function action({ context, request }: Route.ActionArgs) {
  const { db, viewer } = await viewerOf(context);
  const result = await runTaskAction(db, viewer, await request.formData());
  return result.ok ? result : data(result, { status: 400 });
}

/**
 * Each person's to-do list (docs/feature-admin-console.md → Tasks): the open tasks they're
 * responsible for, newest first, under the admins' Urgent tasks, in two parts, those given to them by name and those a team of
 * theirs has, then completed ones folded away underneath, and the conversations that tag them, to answer there. Admins
 * can switch to every task.
 */
export default function TasksPage({ loaderData }: Route.ComponentProps) {
  const { viewerId, isAdmin, all, zone, today, people, open, completed, taggedThreads, urgent } = loaderData;
  const day = (d: Date | string) => formatWhen(d, { dateStyle: "medium", timeZone: zone });
  const when = (d: Date | string) => formatWhen(d, { dateStyle: "medium", timeStyle: "short", timeZone: zone });
  const everyone = people.map((p) => ({ id: p.id, teams: p.teams }));
  const { individual, team } = splitByOwner(open, everyone);
  const opens = useRowLink();

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl font-semibold">{all ? "All tasks" : "Tasks"}</h1>
        <Link to="/admin/tasks/new" className="inline-flex items-center gap-2 rounded-lg bg-[#C2E7FF] px-5 py-3 font-semibold text-[#001D35] shadow-sm hover:shadow-md">
          <span aria-hidden="true">+</span> New task
        </Link>
      </div>

      {urgent && <UrgentTasks {...urgent} day={day} />}

      <p className="mb-4 rounded-lg bg-black/5 px-4 py-2 text-sm dark:bg-white/10">
        {all ? (
          <>Showing every task. <Link to="/admin/tasks" className="font-semibold underline">Show only mine</Link></>
        ) : (
          <>
            Showing the tasks you're responsible for. Ones you haven't opened yet are tinted blue.
            {isAdmin && <> <Link to="/admin/tasks?all=1" className="font-semibold underline">View all tasks</Link></>}
          </>
        )}
      </p>

      <OpenTasks
        heading={all ? "Individual tasks" : "My tasks"}
        empty={all ? "No open tasks for individuals." : "Nothing given to you by name. Tasks you're made responsible for, and emails you flag in the inbox, show up here."}
        tasks={individual}
        {...{ viewerId, people, today, day }}
      />
      <OpenTasks
        heading="Team tasks"
        empty={all ? "No open tasks for a team." : "Nothing given to a team of yours."}
        tasks={team}
        {...{ viewerId, people, today, day }}
      />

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
                  <th scope="col" className="w-44 py-2 pr-3"><span className="sr-only">View and edit</span></th>
                </tr>
              </thead>
              <tbody>
                {completed.map((t) => (
                  <tr key={t.id} onClick={opens(`/admin/tasks/${t.id}`)} className={`cursor-pointer border-b border-black/5 last:border-0 dark:border-white/5 ${subjectColor(t.topic)}`}>
                    <td className="py-2 pl-3 align-top">
                      <TaskStatusMenu taskId={t.id} title={t.title} people={people} status="completed" />
                    </td>
                    <TaskCell task={t} done />
                    <td className="py-2.5 pr-4 align-top"><Responsible people={t.people} teams={t.teams} viewer={viewerId} everyone={people} /></td>
                    <td className="py-2.5 pr-4 align-top whitespace-nowrap">{day(t.openedAt)}</td>
                    <td className="py-2.5 pr-4 align-top">
                      {day(t.completedAt!)}
                      {t.completedByName && <span className="block text-xs opacity-75">by {t.completedByName}</span>}
                    </td>
                    <OpenCell task={t} />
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
          <p className="mb-3 text-sm opacity-80">Conversations that tag you, which you can reply to here. The tasks aren't on your list unless you're responsible for them too.</p>
          {taggedThreads.length === 0 ? (
            <p className="opacity-75">Nobody has tagged you in a comment.</p>
          ) : (
            <ul className="grid gap-3">
              {taggedThreads.map((t) => (
                <li key={t.id} className="rounded-lg border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-transparent">
                  <p className="mb-2 text-sm">
                    On <Link to={`/admin/tasks/${t.taskId}`} className="font-semibold underline">{t.taskTitle}</Link>
                    {t.taskCompleted && <span className="opacity-75"> (completed)</span>}
                  </p>
                  <TaskThread thread={t} taskId={t.taskId} {...{ viewerId, people, when }} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

/** A tint over a row's own color for a task the viewer hasn't opened yet, like an unread notification. */
const NOT_SEEN = "bg-[linear-gradient(rgb(8_102_255/0.10),rgb(8_102_255/0.10))] dark:bg-[linear-gradient(rgb(77_148_255/0.18),rgb(77_148_255/0.18))]";

/** One part of the open tasks, with its count, as a table. */
function OpenTasks({ heading, empty, tasks, viewerId, people, today, day }: {
  heading: string;
  empty: string;
  tasks: TaskRow[];
  viewerId: string;
  people: (TaskPerson & { teams: string[] })[];
  today: string;
  day: (d: Date | string) => string;
}) {
  const opens = useRowLink();
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-xl font-semibold">{heading} <span className="text-base font-normal opacity-75">({tasks.length})</span></h2>
      {tasks.length === 0 ? (
        <p className="rounded-lg border border-black/10 bg-white px-4 py-6 text-center opacity-80 dark:border-white/10 dark:bg-transparent">{empty}</p>
      ) : (
        <TaskTable>
          <thead className="border-b border-black/10 text-xs tracking-wide uppercase opacity-80 dark:border-white/10">
            <tr>
              <th scope="col" className="w-32 py-2 pl-3">Status</th>
              <th scope="col" className="py-2 pr-4">Task</th>
              <th scope="col" className="w-44 py-2 pr-4">Responsible</th>
              <th scope="col" className="w-28 py-2 pr-4">Opened</th>
              <th scope="col" className="w-28 py-2 pr-4">Due</th>
              <th scope="col" className="w-44 py-2 pr-3"><span className="sr-only">View and edit</span></th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id} onClick={opens(`/admin/tasks/${t.id}`)} className={`cursor-pointer border-b border-black/5 last:border-0 hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgba(60,64,67,.3)] dark:border-white/5 ${subjectColor(t.topic)} ${t.seen ? "" : NOT_SEEN}`}>
                <td className="py-2 pl-3 align-top">
                  <TaskStatusMenu taskId={t.id} title={t.title} people={people} status={taskStatus(t)} />
                </td>
                <TaskCell task={t} isNew={!t.seen} />
                <td className="py-2.5 pr-4 align-top"><Responsible people={t.people} teams={t.teams} viewer={viewerId} everyone={people} /></td>
                <td className="py-2.5 pr-4 align-top whitespace-nowrap">{day(t.openedAt)}</td>
                <td className="py-2.5 pr-4 align-top whitespace-nowrap"><DueDate dueOn={t.dueOn} today={today} /></td>
                <OpenCell task={t} />
              </tr>
            ))}
          </tbody>
        </TaskTable>
      )}
    </section>
  );
}

function TaskTable({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-black/10 bg-white dark:border-white/10 dark:bg-transparent">
      <table className="w-full min-w-[53rem] table-fixed text-left text-sm">{children}</table>
    </div>
  );
}

/** The end of a task's row: the way into its page, then a red number when it has comments the viewer hasn't seen. */
function OpenCell({ task }: { task: { id: string; title: string; unread: number } }) {
  return (
    <td className="py-1.5 pr-3 align-top whitespace-nowrap">
      <Link to={`/admin/tasks/${task.id}`} aria-label={`View and edit ${task.title}`} className={`inline-block ${secondaryButton}`}>
        View and edit
      </Link>
      {task.unread > 0 && (
        <span title={`${task.unread} unread ${task.unread === 1 ? "comment" : "comments"}`} className="ml-2 inline-block rounded-full bg-[#B3261E] px-2 py-0.5 text-xs font-bold text-white">
          {task.unread}
          <span className="sr-only"> unread {task.unread === 1 ? "comment" : "comments"}</span>
        </span>
      )}
    </td>
  );
}

/** The task's name, linking to its page as a click anywhere on the row does, with its subject and the comment count under it. */
function TaskCell({ task, done = false, isNew = false }: { task: { id: string; title: string; emailSubject: string | null; topic: string | null; comments: number }; done?: boolean; isNew?: boolean }) {
  const subject = task.topic && topicLabel(task.topic);
  // A contact form email's subject line only repeats the subject's name.
  const line = task.emailSubject && task.emailSubject !== `Contact Form: ${subject}` ? `“${task.emailSubject}”` : null;
  const details = [subject, line, task.comments > 0 && `${task.comments} ${task.comments === 1 ? "comment" : "comments"}`].filter(Boolean);
  return (
    <td className="py-2.5 pr-4 align-top">
      <Link to={`/admin/tasks/${task.id}`} className={`font-semibold ${done ? "opacity-80" : ""}`}>
        {isNew && <><span aria-hidden="true" className="mr-1.5 inline-block size-2 rounded-full bg-[#0866FF] align-middle dark:bg-[#4D94FF]" /><span className="sr-only">New: </span></>}
        {task.title}
      </Link>
      {details.length > 0 && <span className="mt-0.5 block truncate text-xs opacity-75">{details.join(" · ")}</span>}
    </td>
  );
}
