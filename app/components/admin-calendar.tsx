import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router";

import { DOUBLE_BOOKED_RING, doubleBookedMark, DoubleBookedTag } from "~/components/double-booked";
import { useNow } from "~/components/use-now";
import { daysOf, onDay } from "~/lib/admin-events";
import { addMonths, layoutDay, monthGrid, monthStart } from "~/lib/calendar";
import { dayHeading, dayKey, timeRange } from "~/lib/format-time";

/** The calendars the page can show, each with its color, which marks a stripe and never text alone. */
export const CALENDARS = {
  admin: { label: "Organizing Team", color: "#3B82A6" },
  limicon: { label: "Limicon Calendar", color: "#C2611A" },
  liminal: { label: "Liminal Calendar", color: "#8E5BB5" },
  own: { label: "My Google Calendar", color: "#5E8B3A" },
} as const;
export type CalendarKey = keyof typeof CALENDARS;

/** Something on one of the calendars: at a time, or on whole days. */
export type CalendarItem = { id: string; calendar: CalendarKey; title: string; href: string | null; /** What else the viewer is booked for then. */ clashes?: string[] } & ({ startsAt: Date | string; endsAt: Date | string } | { first: string; last: string });
type Timed = Extract<CalendarItem, { startsAt: Date | string }>;

const isTimed = (item: CalendarItem): item is Timed => "startsAt" in item;
const formatDay = (key: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(`${key}T12:00:00Z`));
const onDate = (item: CalendarItem, day: string, zone: string) => (isTimed(item) ? onDay(item, day, zone) !== null : item.first <= day && item.last >= day);
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const line = "border-brand-c9dadc dark:border-brand-24363b";

/** An item's button for the team's own events, or its link to where the others live. */
function Item({ item, onOpen, className, children, label }: { item: CalendarItem; onOpen: (id: string) => void; className: string; children: ReactNode; label: string }) {
  const style = { borderLeftColor: CALENDARS[item.calendar].color };
  const shared = `${className} relative flex w-full flex-col justify-start overflow-hidden rounded-lg border border-l-4 text-left dark:border-brand-2c4248 ${line} ${item.clashes?.length ? DOUBLE_BOOKED_RING : ""}`;
  if (item.calendar === "admin") {
    return <button type="button" onClick={() => onOpen(item.id)} aria-label={label} title={item.title} style={style} className={`${shared} bg-white hover:bg-brand-e2e8e9 dark:bg-brand-162826 dark:hover:bg-brand-24363b`}>{children}</button>;
  }
  const plain = `${shared} bg-brand-f4f7f7 dark:bg-brand-0f1c1e`;
  return item.href ? (
    <a href={item.href} target="_blank" rel="noreferrer" aria-label={`${label} (opens in a new tab)`} title={item.title} style={style} className={`${plain} hover:bg-brand-e2e8e9 dark:hover:bg-brand-24363b`}>{children}</a>
  ) : (
    <span title={item.title} style={style} className={plain}>{children}</span>
  );
}

const describe = (item: CalendarItem, zone: string) => `${CALENDARS[item.calendar].label}: ${item.title}, ${isTimed(item) ? timeRange(new Date(item.startsAt), new Date(item.endsAt), zone) : "all day"}${item.clashes?.length ? `, double booked with ${item.clashes.join(", ")}` : ""}`;

/** A month to pick a day from, beside the day view. Days with something on the team's calendar have a dot. */
export function MiniMonth({ date, today, busy, dateHref }: { date: string; today: string; busy: ReadonlySet<string>; dateHref: (date: string) => string }) {
  const first = monthStart(date);
  const arrow = "grid size-8 place-items-center rounded-lg text-lg hover:bg-black/5 dark:hover:bg-white/10";
  return (
    <section aria-label="Choose a date">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{formatDay(first, { month: "long", year: "numeric" })}</h3>
        <span className="flex">
          <Link to={dateHref(addMonths(first, -1))} preventScrollReset className={arrow} aria-label={formatDay(addMonths(first, -1), { month: "long" })}>‹</Link>
          <Link to={dateHref(addMonths(first, 1))} preventScrollReset className={arrow} aria-label={formatDay(addMonths(first, 1), { month: "long" })}>›</Link>
        </span>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-sm">
        {WEEKDAYS.map((name) => <span key={name} aria-hidden="true" className="py-1 text-xs opacity-75">{name[0]}</span>)}
        {monthGrid(first).flat().map(({ date: day, inMonth }) => (
          <Link
            key={day}
            to={dateHref(day)}
            preventScrollReset
            aria-label={`${dayHeading(day)}${day === today ? ", today" : ""}${busy.has(day) ? ", has events" : ""}`}
            aria-current={day === date ? "date" : undefined}
            className={`relative mx-auto grid size-8 place-items-center rounded-lg ${day === date ? "bg-brand-15383f font-semibold text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : `hover:bg-black/5 dark:hover:bg-white/10 ${day === today ? "font-bold underline" : ""} ${inMonth ? "" : "opacity-50"}`}`}
          >
            {Number(day.slice(8))}
            {busy.has(day) && <span aria-hidden="true" className="absolute bottom-0.5 size-1 rounded-full" style={{ background: CALENDARS.admin.color }} />}
          </Link>
        ))}
      </div>
    </section>
  );
}

const HOUR_REM = 3;
const pad = (n: number) => String(n).padStart(2, "0");
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const clockLabel = (minutes: number) => `${Math.floor(minutes / 60) % 12 || 12}${minutes % 60 ? `:${pad(minutes % 60)}` : ""} ${minutes < 720 ? "AM" : "PM"}`;

/**
 * One day, every hour of it, with each calendar shown in a column of its own so they compare side by
 * side. Clicking a half hour starts an event then. It opens scrolled to the morning, or to the day's
 * first item when that's earlier.
 */
export function DayView({ day, today, zone, items, calendars, loadedAt, onAdd, onOpen }: {
  day: string;
  today: string;
  zone: string;
  items: CalendarItem[];
  calendars: CalendarKey[];
  loadedAt: Date;
  onAdd: (date: string, time: string) => void;
  onOpen: (id: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const now = useNow(loadedAt);
  const timed = items.filter(isTimed).flatMap((item) => {
    const at = onDay(item, day, zone);
    return at ? [{ item, ...at }] : [];
  });
  const wholeDay = items.filter((item) => !isTimed(item) && onDate(item, day, zone));
  const firstAt = Math.min(8 * 60, ...timed.filter((t) => t.start > 0).map((t) => t.start));
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = (box.scrollHeight / 24) * Math.max(0, firstAt / 60 - 0.5);
    // Only when the day changes: adding an event shouldn't move the page under the viewer.
  }, [day]); // eslint-disable-line react-hooks/exhaustive-deps
  const nowAt = day === today ? onDay({ startsAt: new Date(now), endsAt: new Date(now + 60_000) }, day, zone)?.start : undefined;
  const columns = { gridTemplateColumns: `3.25rem repeat(${calendars.length}, minmax(${calendars.length > 2 ? "7.5rem" : "0"}, 1fr))` };

  return (
    <div ref={scroller} className={`relative max-h-[70vh] min-h-80 overflow-auto rounded-lg border bg-white dark:bg-brand-12201f ${line}`}>
      <div className={`sticky top-0 z-20 grid border-b bg-white dark:bg-brand-12201f ${line}`} style={columns}>
        <span />
        {calendars.map((key) => (
          <div key={key} className={`min-w-0 border-l px-2 py-2 ${line}`}>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: CALENDARS[key].color }} />
              {CALENDARS[key].label}
            </h3>
            {wholeDay.filter((i) => i.calendar === key).map((item) => (
              <Item key={item.id} item={item} onOpen={onOpen} label={describe(item, zone)} className="mt-1 px-1.5 py-0.5 text-xs"><span className="block w-full truncate">{item.title}</span></Item>
            ))}
          </div>
        ))}
      </div>
      <div className="relative grid" style={{ ...columns, height: `${24 * HOUR_REM}rem` }}>
        <div aria-hidden="true" className="relative">
          {Array.from({ length: 23 }, (_, i) => (
            <span key={i} className="absolute right-1.5 -translate-y-1/2 text-xs whitespace-nowrap opacity-75" style={{ top: `${(i + 1) * HOUR_REM}rem` }}>{clockLabel((i + 1) * 60)}</span>
          ))}
        </div>
        {calendars.map((key) => (
          <div key={key} className={`relative border-l [--hour-line:#c9dadc] dark:[--hour-line:#24363b] ${line}`}
            style={{ backgroundImage: "linear-gradient(to bottom, var(--hour-line) 1px, transparent 1px)", backgroundSize: `100% ${HOUR_REM}rem` }}>
            {Array.from({ length: 48 }, (_, i) => (
              // The New event button is the keyboard's way in, so Tab doesn't stop 48 times.
              <button key={i} type="button" tabIndex={-1} aria-label={`Add an event at ${clockLabel(i * 30)}`} onClick={() => onAdd(day, clock(i * 30))}
                className="absolute inset-x-0 hover:bg-black/5 dark:hover:bg-white/10" style={{ top: `${(i * HOUR_REM) / 2}rem`, height: `${HOUR_REM / 2}rem` }} />
            ))}
            <ul aria-label={CALENDARS[key].label}>
              {layoutDay(timed.filter((t) => t.item.calendar === key)).map((block) => (
                <li key={block.item.id} className="absolute p-px" style={{
                  top: `${(block.start / 60) * HOUR_REM}rem`, height: `${((Math.min(block.end, 1440) - block.start) / 60) * HOUR_REM}rem`,
                  left: `${(block.lane / block.lanes) * 100}%`, width: `${100 / block.lanes}%`,
                }}>
                  <Item item={block.item} onOpen={onOpen} label={describe(block.item, zone)} className="h-full px-1.5 py-0.5 text-xs leading-tight sm:text-sm">
                    <span className={`block font-semibold [overflow-wrap:anywhere] ${block.end - block.start <= 30 ? "line-clamp-1" : ""}`}>{doubleBookedMark(block.item.clashes)}{block.item.title}</span>
                    <span className="flex shrink-0 flex-wrap items-center gap-x-1.5">
                      <DoubleBookedTag clashes={block.item.clashes} />
                      <span className="block text-xs tabular-nums">{timeRange(new Date(block.item.startsAt), new Date(block.item.endsAt), zone)}</span>
                    </span>
                  </Item>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {nowAt !== undefined && <span aria-hidden="true" className="pointer-events-none absolute right-0 left-13 z-10 border-t-2 border-[#B3261E] dark:border-[#F2B8B5]" style={{ top: `${(nowAt / 60) * HOUR_REM}rem` }} />}
      </div>
    </div>
  );
}

/** The time something starts on `day`, before its title in the month; nothing for whole days or one carrying on from the day before. */
function startsOn(item: CalendarItem, day: string, zone: string): string {
  const start = isTimed(item) && dayKey(new Date(item.startsAt), zone) === day ? onDay(item, day, zone)?.start : undefined;
  return start === undefined ? "" : `${clockLabel(start)} `;
}

/** A month. Clicking a date's box starts an event on it, its number opens the day, and phones show dots for what's on. */
export function MonthGrid({ date, today, zone, items, dayHref, onAdd, onOpen }: {
  date: string;
  today: string;
  zone: string;
  items: CalendarItem[];
  dayHref: (date: string) => string;
  onAdd: (date: string, time: string) => void;
  onOpen: (id: string) => void;
}) {
  const SHOWN = 4;
  const byDay = new Map<string, CalendarItem[]>();
  for (const { date: day } of monthGrid(date).flat()) byDay.set(day, items.filter((item) => !isTimed(item) && onDate(item, day, zone)));
  for (const item of items.filter(isTimed)) for (const day of daysOf(item, zone)) byDay.get(day)?.push(item);
  for (const list of byDay.values()) list.sort((a, b) => (isTimed(a) ? new Date(a.startsAt).getTime() : 0) - (isTimed(b) ? new Date(b.startsAt).getTime() : 0));
  return (
    <div className={`overflow-hidden rounded-lg border bg-white dark:bg-brand-12201f ${line}`}>
      <div aria-hidden="true" className={`grid grid-cols-7 border-b ${line}`}>
        {WEEKDAYS.map((name) => <div key={name} className="py-2 text-center text-xs font-semibold sm:text-sm">{name.slice(0, 3)}</div>)}
      </div>
      {monthGrid(date).map((week) => (
        <div key={week[0]!.date} className={`grid grid-cols-7 border-b last:border-b-0 ${line}`}>
          {week.map(({ date: day, inMonth }) => {
            const list = byDay.get(day)!;
            return (
              <div key={day} className={`relative min-h-16 min-w-0 border-l p-1 first:border-l-0 sm:min-h-32 ${line} ${inMonth ? "" : "bg-brand-f4f7f7 dark:bg-brand-0b1417"}`}>
                <button type="button" onClick={() => onAdd(day, "09:00")} aria-label={`Add an event on ${dayHeading(day)}`} className="absolute inset-0 hover:bg-black/5 dark:hover:bg-white/10" />
                <Link to={dayHref(day)} aria-label={`Open ${dayHeading(day)}${day === today ? ", today" : ""}${list.length ? `, ${list.length} on it` : ""}`}
                  className={`relative inline-flex size-7 items-center justify-center rounded-lg text-xs font-semibold hover:underline sm:text-sm ${day === today ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : inMonth ? "" : "opacity-60"}`}>
                  {Number(day.slice(8))}
                </Link>
                <span aria-hidden="true" className="pointer-events-none relative flex flex-wrap gap-0.5 px-1 sm:hidden">
                  {list.slice(0, 6).map((item) => <span key={`${item.calendar}-${item.id}`} className="size-2 rounded-full" style={{ background: item.clashes?.length ? "#B3261E" : CALENDARS[item.calendar].color }} />)}
                </span>
                <ul className="mt-0.5 hidden gap-0.5 sm:grid">
                  {list.slice(0, list.length > SHOWN ? SHOWN - 1 : SHOWN).map((item) => (
                    <li key={`${item.calendar}-${item.id}`} className="min-w-0">
                      <Item item={item} onOpen={onOpen} label={describe(item, zone)} className="px-1 text-xs"><span className={`block w-full truncate ${item.clashes?.length ? "font-semibold text-[#B3261E] dark:text-[#F2B8B5]" : ""}`}>{item.clashes?.length ? "⚠ " : ""}{startsOn(item, day, zone)}{item.title}</span></Item>
                    </li>
                  ))}
                  {list.length > SHOWN && <li className="relative"><Link to={dayHref(day)} className="px-1 text-xs font-semibold hover:underline">+{list.length - SHOWN + 1} more<span className="sr-only"> on {dayHeading(day)}</span></Link></li>}
                </ul>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
