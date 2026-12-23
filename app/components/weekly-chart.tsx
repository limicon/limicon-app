/** Weekly counts as columns, for the console's Overview and Insights. */
import type { ReactNode } from "react";

import { card, formatWhen } from "~/components/admin-ui";
import type { WeekCount } from "~/lib/insights";

/**
 * One column a week, oldest first, with a hover label on each and a table for screen readers. A week
 * nothing was recorded in has no column. `last` names the last week under the chart; without it, its date shows.
 */
export function WeeklyChart({ title, note, unit, weeks, last }: { title: string; note?: ReactNode; unit: string; weeks: WeekCount[]; last?: string }) {
  const max = Math.max(1, ...weeks.map((week) => week.count ?? 0));
  const label = (weekOf: string) => formatWhen(`${weekOf}T00:00:00Z`, { month: "short", day: "numeric" });
  const shown = (count: number | null) => count ?? "not recorded";
  return (
    <figure className={card}>
      <figcaption className="font-semibold">
        {title} {note && <span className="font-normal opacity-80">· {note}</span>}
      </figcaption>
      <div aria-hidden="true" className="mt-4 flex h-40 items-end gap-0.5 border-b border-brand-c9dadc dark:border-brand-3a5359">
        {weeks.map((week) => (
          <div key={week.weekOf} className="group relative flex h-full flex-1 items-end justify-center">
            {week.count !== null && (
              <div
                className="w-full max-w-8 rounded-t bg-brand-2e6b78 group-hover:bg-brand-15383f dark:bg-brand-8cc7d3 dark:group-hover:bg-brand-c4e4ea"
                style={{ height: week.count ? `${(week.count / max) * 100}%` : "2px", opacity: week.count ? 1 : 0.35 }}
              />
            )}
            <div className="pointer-events-none absolute bottom-full mb-1 hidden rounded-lg bg-brand-15383f px-2 py-1 text-xs whitespace-nowrap text-white group-hover:block dark:bg-brand-e3eef0 dark:text-brand-15383f">
              Week of {label(week.weekOf)}: {shown(week.count)}
            </div>
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-1 flex justify-between text-xs opacity-80">
        <span>{label(weeks[0]!.weekOf)}</span>
        <span>{last ?? label(weeks.at(-1)!.weekOf)}</span>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer">Show as a table</summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr>
              <th scope="col" className="py-1 font-semibold">Week of</th>
              <th scope="col" className="py-1 text-right font-semibold">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week.weekOf} className="border-t border-brand-e2e8e9 dark:border-brand-24363b">
                <td className="py-1">{label(week.weekOf)}</td>
                <td className="py-1 text-right tabular-nums">{shown(week.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** What a chart says about weeks nothing was recorded in. */
export const missingNote = (weeks: WeekCount[]) =>
  weeks.every((w) => w.count === null) ? "not recorded" : weeks.some((w) => w.count === null) ? "weeks before recording began are blank" : undefined;
