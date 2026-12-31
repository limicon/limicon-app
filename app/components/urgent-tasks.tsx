import { Link } from "react-router";

import { secondaryButton } from "~/components/admin-ui";
import type { UrgentTask } from "~/lib/urgent.server";

/**
 * Urgent tasks, in a box of their own at the top of Tasks: each opens what it's about. Addressing
 * a report or checking off a request there completes it here, with who did it.
 */
export function UrgentTasks({ open, done, day }: { open: UrgentTask[]; done: UrgentTask[]; day: (d: Date | string) => string }) {
  return (
    <section
      id="urgent"
      aria-labelledby="urgent-heading"
      className="mb-8 scroll-mt-20 rounded-lg border-2 border-[#B3261E] bg-white p-4 md:scroll-mt-4 dark:border-[#F2B8B5] dark:bg-brand-12201f"
    >
      <h2 id="urgent-heading" className="text-xl font-semibold text-[#B3261E] dark:text-[#F2B8B5]">
        Urgent tasks <span className="text-base font-normal">({open.length})</span>
      </h2>
      {open.length === 0 ? (
        <p className="mt-2">Nothing urgent right now.</p>
      ) : (
        <ul className="mt-2 divide-y divide-black/10 dark:divide-white/15">
          {open.map((task) => (
            <li key={task.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="font-semibold wrap-anywhere">
                  <Link to={task.to} className="underline">{task.title}</Link>
                </p>
                {task.detail && <p className="line-clamp-2 text-sm wrap-anywhere">{task.detail}</p>}
              </div>
              <p className="text-sm whitespace-nowrap opacity-80">{day(task.at)}</p>
              {task.addressAt && (
                <Link to={task.addressAt} aria-label={`Mark as addressed: ${task.title}`} className={secondaryButton}>Mark as addressed</Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <details className="mt-2 border-t border-black/10 pt-2 dark:border-white/15">
          <summary className="cursor-pointer font-semibold">
            Completed <span className="font-normal">({done.length})</span>
          </summary>
          <ul className="mt-1 divide-y divide-black/10 dark:divide-white/15">
            {done.map((task) => (
              <li key={task.key} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
                <Link to={task.addressAt ?? task.to} className="font-semibold underline wrap-anywhere">{task.title}</Link>
                <span>Completed{task.doneBy ? ` by ${task.doneBy}` : ""}, {day(task.doneAt!)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
