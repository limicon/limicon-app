import { useCallback, useEffect, useState } from "react";
import { Form, Link, useFetcher, useSearchParams } from "react-router";

import { CALENDARS, DayView, MiniMonth, MonthGrid, type CalendarItem, type CalendarKey } from "~/components/admin-calendar";
import { EventDetails, EventForm, type EventOutcome } from "~/components/admin-event-dialog";
import { Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { useBrowserZone } from "~/components/schedule-refresh";
import { servicesContext } from "~/context";
import { checkEvent, clashesWith, daysOf, eventKey, wholeDays } from "~/lib/admin-events";
import { deleteAdminEvent, getAdminEventOn, getShows, listAdminEvents, listCommitments, listGuestOptions, listOverlay, saveAdminEvent, setShown, type Target } from "~/lib/admin-events.server";
import { isUuid } from "~/lib/uuid";
import { addDays, addMonths, monthStart, parseDate, viewDays, viewRange } from "~/lib/calendar";
import { dayHeading, dayKey, zoneAbbreviation, zoneName } from "~/lib/format-time";
import { calendarConnection, type OwnItem } from "~/lib/personal-calendar.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { instantToZoned } from "~/lib/zoned-time";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/schedule";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("organizing")];

export const handle = { fullWidth: true };

export function meta({}: Route.MetaArgs) {
  return [{ title: "Calendar · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const params = new URL(request.url).searchParams;
  const { zone, source } = await getViewerZone(db, viewer, request.headers.get("Cookie"));
  const now = new Date();
  const today = dayKey(now, zone);
  const view = params.get("view") === "day" ? ("day" as const) : ("month" as const);
  const date = parseDate(params.get("date")) ?? today;
  // The day view's small calendar marks days with events, so both views load the whole month.
  const days = viewDays("month", date);
  const range = viewRange(days, zone);
  const shows = await getShows(db, viewer);
  const asked = params.get("event");
  const [found, limicon, liminal, options, connection, asking, booked] = await Promise.all([
    listAdminEvents(db, range),
    shows.limicon ? listOverlay(db, "limicon", range) : [],
    shows.liminal ? listOverlay(db, "liminal", range) : [],
    listGuestOptions(db),
    services.settings.personalCalendar ? calendarConnection(db, viewer) : { status: "off" as const, access: "busy" as const },
    isUuid(asked) ? getAdminEventOn(db, asked, parseDate(params.get("on"))) : null,
    listCommitments(db, viewer, range, true),
  ]);
  // Events the viewer is invited to that share time with something else they're booked for, until they're over.
  const mine = new Set(booked.map((b) => b.key));
  const marked = <T extends { startsAt: Date; endsAt: Date }>(entry: T, key: string) => ({ ...entry, key, clashes: mine.has(key) && entry.endsAt > now ? clashesWith({ ...entry, key }, booked) : [] });
  const events = found.map((e) => marked(e, eventKey(e)));
  const opened = asking && marked(asking, eventKey(asking));
  return {
    view, date, today, zone, zoneSource: source, loadedAt: now, days, shows, events, limicon: limicon.map((s) => marked(s, s.id)), liminal: liminal.map((s) => marked(s, s.id)), options, own: connection.status, ownAccess: connection.access, opened,
    me: options.find((o) => o.key === `person:${viewer}`) ?? null,
    invites: services.settings.calendarInvites,
    google: params.get("google"),
  };
}

/** Adds, changes or deletes an event, which anyone on the team can, or remembers which calendars the viewer shows. */
export async function action({ context, request }: Route.ActionArgs): Promise<EventOutcome> {
  const services = context.get(servicesContext);
  const db = services.db();
  const form = await request.formData();
  if (form.get("intent") === "show") {
    const calendar = (["limicon", "liminal", "own"] as const).find((key) => key === form.get("calendar"));
    if (calendar) await setShown(db, services.viewer!.userId, calendar, form.get("on") === "true");
    return { ok: true };
  }
  const id = form.get("id");
  const scope = (["one", "later", "all"] as const).find((s) => s === form.get("scope")) ?? "one";
  const target: Target | undefined = isUuid(id) ? { id, on: parseDate(String(form.get("on") ?? "")) ?? "", scope } : undefined;
  const gone = { ok: false as const, problem: "Someone has deleted this event. Close this to see the calendar now." };
  if (form.get("intent") === "delete") return target && (await deleteAdminEvent(db, target)) ? { ok: true } : gone;
  if (form.get("intent") !== "save" || (id !== null && !target)) return { ok: false, problem: "Unknown action." };
  const checked = checkEvent(form);
  if (!checked.ok) return checked;
  const saved = await saveAdminEvent(db, services.viewer!.userId, checked.event, target);
  if (saved === "gone") return gone;
  if (saved === "guests") return { ok: false, errors: { guests: "One of those guests is no longer an admin or a group. Reload the page and choose again." } };
  return { ok: true };
}

/** Each day of an all-day event. */
function daysFrom({ first, last }: { first: string; last: string }): string[] {
  const days = [first];
  while (days.at(-1)! < last) days.push(addDays(days.at(-1)!, 1));
  return days;
}

type Popup = { kind: "new"; date: string; time: string } | { kind: "show" | "edit"; key: string } | null;

const GOOGLE_NOTES: Record<string, { tone: "ok" | "problem"; text: string }> = {
  connected: { tone: "ok", text: "Your Google Calendar is showing here now. Only you can see it." },
  disconnected: { tone: "ok", text: "Your Google Calendar is disconnected, and Limicon no longer has access to it." },
  failed: { tone: "problem", text: "Your Google Calendar wasn't connected. Try again, and leave the calendar permission ticked on Google's page." },
};

/** The Organizing Team's calendar: their events by month or day, beside Limicon's, Liminal's and the viewer's own. */
export default function AdminSchedule({ loaderData }: Route.ComponentProps) {
  const { view, date, today, zone, zoneSource, loadedAt, days, shows, events, limicon, liminal, options, own, ownAccess, opened, me, invites, google } = loaderData;
  useBrowserZone(zoneSource, zone);
  const [params, setParams] = useSearchParams();
  const [popup, setPopup] = useState<Popup>(opened ? { kind: "show", key: opened.key } : null);
  const ownShown = own === "connected" && shows.own;

  // Google answers on its own time, so the page doesn't wait for it.
  const mine = useFetcher<{ ok: true; items: OwnItem[] } | { ok: false; reason: string }>();
  const { load } = mine;
  useEffect(() => {
    if (ownShown) void load(`/admin/schedule/mine?first=${days.first}&last=${days.last}`);
  }, [ownShown, days.first, days.last, load]);

  const changed = (change: Record<string, string | null>) => {
    const to = new URLSearchParams(params);
    for (const key of ["event", "on", "google"]) to.delete(key);
    for (const [key, value] of Object.entries(change)) {
      if (value === null) to.delete(key);
      else to.set(key, value);
    }
    return to;
  };
  const href = (change: Record<string, string | null>) => `/admin/schedule?${changed(change)}`;
  const close = useCallback(() => {
    setPopup(null);
    // So a reload doesn't open it again.
    if (params.has("event")) setParams((now) => {
      now.delete("event");
      now.delete("on");
      return now;
    }, { replace: true, preventScrollReset: true });
  }, [params, setParams]);
  const open = (key: string) => setPopup({ kind: "show", key });
  const add = (on: string, time: string) => setPopup({ kind: "new", date: on, time });

  const items: CalendarItem[] = [
    ...events.map((e) => ({ id: e.key, clashes: e.clashes, calendar: "admin" as const, title: e.title, href: null, ...(e.allDay ? wholeDays(e) : { startsAt: e.startsAt, endsAt: e.endsAt }) })),
    ...limicon.map((s) => ({ ...s, calendar: "limicon" as const, href: `/members/schedule/${s.id}` })),
    ...liminal.map((s) => ({ ...s, calendar: "liminal" as const, href: `/liminal/events/${s.id}` })),
    ...(ownShown && mine.data?.ok ? mine.data.items.map((i) => ({ ...i, calendar: "own" as const })) : []),
  ];
  const calendars: CalendarKey[] = ["admin", ...(shows.limicon ? (["limicon"] as const) : []), ...(shows.liminal ? (["liminal"] as const) : []), ...(ownShown ? (["own"] as const) : [])];
  const shown = popup && popup.kind !== "new" ? (events.find((e) => e.key === popup.key) ?? (opened?.key === popup.key ? opened : null)) : null;

  // New event starts at the next whole hour today, or at 9:00 on another day.
  const addNext = () => {
    const on = view === "day" ? date : date.slice(0, 7) === today.slice(0, 7) ? today : monthStart(date);
    const soon = instantToZoned(new Date(Date.now() + 3_600_000), zone);
    add(on, on === today && soon.date === today ? `${soon.time.slice(0, 2)}:00` : "09:00");
  };

  const [previous, following] = view === "day" ? [addDays(date, -1), addDays(date, 1)] : [addMonths(date, -1), addMonths(date, 1)];
  const monthName = (key: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${key}T12:00:00Z`));
  const name = (key: string) => (view === "day" ? dayHeading(key) : monthName(key));
  const tab = (on: boolean) => `rounded-lg px-4 py-1.5 text-sm font-semibold ${on ? "bg-brand-15383f text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f" : "hover:bg-black/5 dark:hover:bg-white/10"}`;
  const arrow = `${secondaryButton} text-base leading-none`;
  const note = google ? GOOGLE_NOTES[google] : undefined;

  // Centered over the calendar. The title keeps its width, so the arrows stay put from month to month.
  const heading = (
    <div className="flex items-center justify-center gap-3">
      <Link to={href({ date: previous })} preventScrollReset className={arrow} aria-label={name(previous)}>‹</Link>
      <h2 className={`text-center text-xl font-semibold ${view === "day" ? "sm:min-w-[19rem]" : "min-w-[11rem]"}`}>
        {view === "day" ? `${dayHeading(date)}, ${date.slice(0, 4)}` : monthName(date)}
      </h2>
      <Link to={href({ date: following })} preventScrollReset className={arrow} aria-label={name(following)}>›</Link>
    </div>
  );

  const choices = (
    <fieldset>
      <legend className="text-sm font-semibold">Also show</legend>
      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2">
        {(["limicon", "liminal"] as const).map((key) => (
          <CalendarCheckbox key={key} calendar={key} shown={shows[key]} />
        ))}
        {own === "connected" && <CalendarCheckbox calendar="own" shown={shows.own} />}
        {own === "connected" && (
          <Form method="post" action="/admin/schedule/google">
            <button type="submit" name="intent" value="disconnect" className="text-sm underline">Disconnect my Google Calendar</button>
          </Form>
        )}
      </div>
      {own === "connected" && (
        <p className="mt-2 max-w-prose text-xs opacity-80">
          {ownAccess === "busy"
            ? "Limicon sees only when you're busy on your main calendar, team meetings included. "
            : "Limicon can read your calendars, and shows your event names and times. "}
          Only you see them here, and Limicon can&apos;t change them. To choose again, disconnect and connect.
        </p>
      )}
      {own === "broken" && <p className="mt-2 text-xs">Google stopped sharing your calendar with Limicon.</p>}
      {(own === "none" || own === "broken") && <ConnectCalendar again={own === "broken"} access={ownAccess} />}
      {ownShown && mine.data && !mine.data.ok && <p role="status" className="mt-2 text-xs">Your Google Calendar couldn&apos;t be read just now. Reload the page to try again.</p>}
    </fieldset>
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Calendar</h1>
        <button type="button" onClick={addNext} className={primaryButton}><span aria-hidden="true">+ </span>New event</button>
      </div>
      <p className="mt-2 text-sm">
        The Organizing Team&apos;s meetings, in <strong>{zoneName(zone)}</strong> time ({zoneAbbreviation(zone, new Date(`${date}T12:00:00Z`))}). Everyone on the team can see and change them. Click a date or time to add one{invites && <>, or add it to the Limicon Admin calendar in Google</>}.
      </p>
      {note && <div className="mt-4"><Notice tone={note.tone}>{note.text}</Notice></div>}
      <div className="my-5 flex flex-wrap items-start gap-3">
        <div className="mr-auto">{choices}</div>
        <Link to={href({ date: null })} className={secondaryButton}>Today</Link>
        <nav aria-label="View" className="flex gap-1 rounded-lg border border-brand-c9dadc bg-white p-1 dark:border-brand-24363b dark:bg-brand-12201f">
          <Link to={href({ view: "day" })} preventScrollReset aria-current={view === "day" ? "page" : undefined} className={tab(view === "day")}>Day</Link>
          <Link to={href({ view: null })} preventScrollReset aria-current={view === "month" ? "page" : undefined} className={tab(view === "month")}>Month</Link>
        </nav>
      </div>
      {view === "day" ? (
        <div className="grid gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
          <aside>
            <MiniMonth date={date} today={today} busy={new Set(events.flatMap((e) => (e.allDay ? daysFrom(wholeDays(e)) : daysOf(e, zone))))} dateHref={(d) => href({ date: d })} />
          </aside>
          <div className="grid content-start gap-3">
            {heading}
            <DayView day={date} today={today} zone={zone} items={items} calendars={calendars} loadedAt={loadedAt} onAdd={add} onOpen={open} />
          </div>
        </div>
      ) : (
        <div className="grid gap-3">
          {heading}
          <MonthGrid date={date} today={today} zone={zone} items={items} dayHref={(d) => href({ view: "day", date: d })} onAdd={add} onOpen={open} />
        </div>
      )}
      {popup?.kind === "new" && <EventForm event={null} date={popup.date} time={popup.time} zone={zone} options={options} me={me} invites={invites} onClose={close} />}
      {popup?.kind === "show" && shown && <EventDetails key={popup.key} event={shown} clashes={shown.clashes} zone={zone} onEdit={() => setPopup({ kind: "edit", key: popup.key })} onClose={close} />}
      {popup?.kind === "edit" && shown && <EventForm event={shown} date={date} time="09:00" zone={zone} options={options} me={me} invites={invites} onClose={close} />}
    </>
  );
}

const ACCESS = [
  { value: "busy", label: "Only when I'm busy", help: "Your main calendar's times, marked “Busy”. Google never tells Limicon what they are." },
  { value: "full", label: "My full calendar", help: "Event names and times, from the calendars ticked in your Google Calendar. Google's permission covers their details too, and Google warns that it hasn't reviewed this app yet." },
] as const;

/** Connects the viewer's own Google Calendar, once they've chosen how much of it to share. `access` is their last choice. */
function ConnectCalendar({ again, access }: { again: boolean; access: "busy" | "full" }) {
  return (
    <Form method="post" action="/admin/schedule/google" reloadDocument className="mt-4 max-w-prose">
      <fieldset>
        <legend className="text-sm font-semibold">My Google Calendar</legend>
        <div className="mt-1 grid gap-2">
          {ACCESS.map(({ value, label, help }) => (
            <label key={value} className="flex items-start gap-2">
              <input type="radio" name="access" value={value} defaultChecked={value === access} aria-describedby={`access-${value}`} className="mt-1 size-4 shrink-0" />
              <span>
                {label}
                <span id={`access-${value}`} className="block text-xs opacity-80">{help}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" name="intent" value="connect" className={`${secondaryButton} mt-3`}>{again ? "Reconnect my Google Calendar" : "Connect my Google Calendar"}</button>
      <p className="mt-2 text-xs opacity-80">Only you see it here, and Limicon can&apos;t change it.</p>
    </Form>
  );
}

/**
 * Shows or hides a calendar, for this visit and the next ones. It ticks as it's clicked, before the
 * page has loaded what it shows.
 */
function CalendarCheckbox({ calendar, shown }: { calendar: Exclude<CalendarKey, "admin">; shown: boolean }) {
  const fetcher = useFetcher();
  const [checked, setChecked] = useState(shown);
  useEffect(() => setChecked(shown), [shown]);
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(event) => {
        setChecked(event.target.checked);
        void fetcher.submit({ intent: "show", calendar, on: String(event.target.checked) }, { method: "post", action: "/admin/schedule" });
      }} className="size-4" style={{ accentColor: CALENDARS[calendar].color }} />
      <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: CALENDARS[calendar].color }} />
      {CALENDARS[calendar].label}
    </label>
  );
}
