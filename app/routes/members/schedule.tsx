import { useEffect, useRef, useState } from "react";
import { Form, Link, redirect, useNavigation, useSearchParams, useSubmit } from "react-router";

import { CalendarSubscribe } from "~/components/calendar-subscribe";
import { RichText } from "~/components/rich-text";
import { RsvpButton } from "~/components/rsvp-button";
import { SessionPhoto } from "~/components/session-photo";
import { CocreationBadge, SeriesBadge } from "~/components/series-badge";
import { useBrowserZone, useScheduleRefresh } from "~/components/schedule-refresh";
import { TypeLabel, TypeLabels } from "~/components/type-label";
import { MonthView, ThreeDayView } from "~/components/schedule-calendar";
import { servicesContext } from "~/context";
import { LAYOUTS, defaultDate, monthStart, parseDate, parseLayout, viewDays, viewRange, type ScheduleLayout } from "~/lib/calendar";
import { dayHeading, dayKey, timeRange, zoneAbbreviation, zoneName } from "~/lib/format-time";
import { getScheduleLayout, saveScheduleLayout } from "~/lib/schedule-layout.server";
import { listScheduledSessions, scheduleVersion, type ScheduledSession } from "~/lib/schedule.server";
import { publishDraft } from "~/lib/session-actions.server";
import { listHostedSessions, type HostedSession } from "~/lib/sessions.server";
import { SESSION_TYPES, THEMES } from "~/lib/session-form";
import { sessionColor } from "~/lib/type-colors";
import { getViewerZone, setOwnTimeZone } from "~/lib/viewer-zone.server";
import { isValidTimeZone, timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/schedule";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Schedule · Members · Limicon" }];
}

type ScheduleView = "all" | "mine" | "hosting";

const VIEWS: { value: ScheduleView; label: string }[] = [
  { value: "all", label: "Limicon Schedule" },
  { value: "mine", label: "My Schedule" },
  { value: "hosting", label: "Hosting" },
];

/** What the schedule shows, rather than how it's searched and filtered: clearing filters keeps these. */
const KEPT_PARAMS = ["view", "layout", "date"];

/** The schedule's address with only `KEPT_PARAMS`, after applying `change`. */
function keptHref(params: URLSearchParams, change: (next: URLSearchParams) => void = () => {}) {
  const next = new URLSearchParams([...params].filter(([key]) => KEPT_PARAMS.includes(key)));
  change(next);
  const query = next.toString();
  return `/members/schedule${query ? `?${query}` : ""}`;
}

const primaryButton = "rounded bg-[#15383F] px-4 py-2 font-semibold text-[#F3E6D7] dark:bg-[#F3E6D7] dark:text-[#15383F]";

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const [viewerZone, savedLayout] = await Promise.all([
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getScheduleLayout(db, userId),
  ]);

  const params = new URL(request.url).searchParams;
  const theme = params.get("theme");
  const sessionType = params.get("type");
  const view: ScheduleView = params.get("view") === "mine" ? "mine" : params.get("view") === "hosting" ? "hosting" : "all";
  const now = new Date();
  // The 3 Day and Monthly views (CAL-1) show the days around `date` instead of upcoming or past
  // sessions. An address without a layout opens the one the member last picked, and an address
  // with one becomes their pick, so the schedule opens on it on every visit.
  const asked = params.get("layout");
  const layout = asked ? parseLayout(asked) : (savedLayout ?? "list");
  if (asked && layout !== savedLayout) await saveScheduleLayout(db, userId, layout);
  const today = dayKey(now, viewerZone.zone);
  const picked = parseDate(params.get("date")) ?? defaultDate(today, edition?.firstDay ?? null);
  const date = layout === "month" ? monthStart(picked) : picked;
  const filters = {
    layout,
    date,
    today,
    range: layout === "list" ? null : viewRange(viewDays(layout, date), viewerZone.zone),
    viewerId: services.viewer!.userId,
    view,
    mineOnly: view === "mine",
    hostingOnly: view === "hosting",
    now,
    past: layout === "list" && params.get("when") === "past",
    theme: theme && (THEMES as readonly string[]).includes(theme) ? theme : null,
    sessionType: sessionType && SESSION_TYPES.some((t) => t.value === sessionType) ? sessionType : null,
    keyword: params.get("q")?.trim().slice(0, 100) || null,
    cocreationOnly: params.get("cocreation") === "1",
  };

  const [sessions, version, hosted] = edition
    ? await Promise.all([
        listScheduledSessions(db, edition.id, filters),
        scheduleVersion(db, edition.id),
        view === "hosting" ? listHostedSessions(db, services.viewer!.userId, edition.id) : [],
      ])
    : [[], "", []];
  const drafts = hosted.filter((session) => !session.published);
  const published = hosted.find((session) => session.published && session.id === params.get("published"))?.title ?? null;
  const calendar = { calendarId: services.settings.scheduleCalendarId, invites: services.settings.calendarInvites };
  return { sessions, drafts, published, version, viewerZone, filters, timeZones: timeZoneNames(), now: filters.now, calendar };
}

/** Publishes one of the member's drafts, or saves the time zone they picked. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  if (form.get("intent") === "publish") {
    const sessionId = String(form.get("sessionId") ?? "");
    const result = await publishDraft(services, sessionId);
    if (!result.ok) return { sessionId, problems: result.problems };
    // In the address, so the message survives the schedule's own reloads.
    const params = new URLSearchParams(new URL(request.url).searchParams);
    params.delete("_routes");
    params.set("published", sessionId);
    throw redirect(`/members/schedule?${params}`);
  }
  const zone = String(form.get("timeZone") ?? "");
  if (isValidTimeZone(zone)) await setOwnTimeZone(services.db(), services.viewer!.userId, zone);
  return null;
}

export default function Schedule({ loaderData, actionData }: Route.ComponentProps) {
  const { sessions, drafts, published, version, viewerZone, filters, timeZones, now, calendar } = loaderData;
  const zone = viewerZone.zone;
  useScheduleRefresh(version);
  useBrowserZone(viewerZone.source, zone);

  const days = groupByDay(sessions, zone);
  const filtered = Boolean(filters.theme || filters.sessionType || filters.keyword || filters.cocreationOnly);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">{VIEWS.find((v) => v.value === filters.view)!.label}</h1>
        <div className="flex flex-wrap items-center gap-3">
          {calendar.calendarId && <CalendarSubscribe calendarId={calendar.calendarId} invites={calendar.invites} />}
          {filters.view === "hosting" && (
            <Link to="/members/host/new" className={`${primaryButton} px-5 py-2.5`}>
              <span aria-hidden="true">+ </span>Host a Session
            </Link>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <ScheduleToggle view={filters.view} />
        <LayoutTabs layout={filters.layout} />
      </div>
      {published && (
        <p role="status" className="mt-4 rounded-lg border border-[#9ED1C2] bg-[#E6F4EF] p-3 dark:border-[#2B5A4C] dark:bg-[#12291F]">
          “{published}” is on the calendar now.
        </p>
      )}
      {drafts.length > 0 && (
        <Drafts drafts={drafts} zone={zone} problems={actionData?.problems ? { sessionId: actionData.sessionId, problems: actionData.problems } : null} />
      )}
      <TimeZoneLine zone={zone} now={now} timeZones={timeZones} />
      {/* Keyed by the view and layout, so switching either closes the filters again. */}
      <Filters key={`${filters.view}-${filters.layout}`} filters={filters} />
      <Legend />

      {filters.layout === "3day" ? (
        <ThreeDayView sessions={sessions} zone={zone} date={filters.date} today={filters.today} />
      ) : filters.layout === "month" ? (
        <MonthView sessions={sessions} zone={zone} date={filters.date} today={filters.today} />
      ) : days.length === 0 ? (
        <p className="mt-8">
          {filtered
            ? "No sessions match. Try another search, or clear the filters."
            : filters.view === "hosting"
              ? filters.past
                ? "None of the sessions you host have finished yet."
                : drafts.length > 0
                  ? "None of your sessions are on the calendar yet. Publish a draft above when it's ready."
                  : "You aren't hosting any sessions on the calendar yet. Host one with the button above."
              : filters.mineOnly
              ? filters.past
                ? "You didn't RSVP to any sessions that have finished."
                : "You haven't RSVPed to any upcoming sessions yet. RSVP on the Limicon Schedule, and they'll appear here."
              : filters.past
                ? "No sessions have finished yet."
                : "No sessions are on the calendar yet. Hosts can add theirs under Host a session."}
        </p>
      ) : (
        <div className="mt-8 grid gap-8">
          {days.map(([key, daySessions]) => (
            <section key={key} aria-labelledby={`day-${key}`}>
              <h2 id={`day-${key}`} className="sticky top-0 z-10 bg-[#F4F7F7] py-2 text-lg font-semibold dark:bg-[#0B1417]">
                {dayHeading(key)}
              </h2>
              <ul className="mt-2 grid gap-3">
                {daySessions.map((session) => (
                  <li key={session.id}>
                    <SessionCard session={session} zone={zone} canRsvp={!filters.past} hosting={filters.view === "hosting"} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The member's unpublished sessions, above their hosted schedule, each with Edit and Publish to
 * Calendar. Publishing a draft that's missing something lists what to add instead.
 */
function Drafts({ drafts, zone, problems }: { drafts: HostedSession[]; zone: string; problems: { sessionId: string; problems: string[] } | null }) {
  const busy = useNavigation().state !== "idle";
  return (
    <section aria-labelledby="drafts" className="mt-6">
      <h2 id="drafts" className="text-xl font-semibold">Drafts</h2>
      <p className="text-sm">Only you and your co-hosts can see these until you publish them.</p>
      <ul className="mt-3 grid gap-3">
        {drafts.map((draft) => {
          const missing = problems?.sessionId === draft.id ? problems.problems : null;
          return (
            <li key={draft.id} className="rounded-lg border border-dashed border-[#9DB5B9] bg-white p-4 dark:border-[#3A5359] dark:bg-[#12201F]">
              <div className="flex flex-wrap items-center gap-3">
                <div className="mr-auto min-w-0">
                  <h3 className="text-lg font-semibold">{draft.title}</h3>
                  <p className="text-sm">
                    {draft.startsAt && draft.endsAt ? `${dayHeading(dayKey(draft.startsAt, zone))}, ${timeRange(draft.startsAt, draft.endsAt, zone)}` : "No date yet"}
                  </p>
                </div>
                <Link
                  to={`/members/host/${draft.id}`}
                  className="rounded border border-[#15383F] px-4 py-2 font-semibold dark:border-[#8CC7D3]"
                  aria-label={`Edit ${draft.title}`}
                >
                  Edit
                </Link>
                <Form method="post">
                  <input type="hidden" name="sessionId" value={draft.id} />
                  <button type="submit" name="intent" value="publish" disabled={busy} className={`${primaryButton} disabled:opacity-60`}>
                    Publish to Calendar<span className="sr-only">: {draft.title}</span>
                  </button>
                </Form>
              </div>
              {missing && (
                <div role="alert" className="mt-3 rounded-md bg-[#FBEAE8] p-3 text-sm text-[#7A1C14] dark:bg-[#3A1714] dark:text-[#F2B8B5]">
                  <p className="font-semibold">Before this can go on the calendar, open Edit and:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {missing.map((problem) => <li key={problem}>{problem}</li>)}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function groupByDay(sessions: ScheduledSession[], zone: string): [string, ScheduledSession[]][] {
  const days = new Map<string, ScheduledSession[]>();
  for (const session of sessions) {
    const key = dayKey(session.startsAt, zone);
    days.set(key, [...(days.get(key) ?? []), session]);
  }
  return [...days];
}

function SessionCard({ session, zone, canRsvp, hosting }: { session: ScheduledSession; zone: string; canRsvp: boolean; hosting: boolean }) {
  return (
    // The title's link stretches over the whole card, so a click anywhere opens the session; the
    // RSVP and Edit controls sit above it and keep their own clicks.
    <article
      aria-labelledby={`session-${session.id}`}
      className="group relative flex overflow-hidden rounded-lg border border-[#C9DADC] bg-white transition-colors hover:border-[#15383F] hover:bg-[#F7FAFA] has-[a[data-card]:focus-visible]:outline-2 has-[a[data-card]:focus-visible]:outline-[#15383F] dark:border-[#24363B] dark:bg-[#12201F] dark:hover:border-[#8CC7D3] dark:hover:bg-[#162826] dark:has-[a[data-card]:focus-visible]:outline-[#8CC7D3]"
    >
      <span aria-hidden="true" className="w-1.5 shrink-0" style={{ background: sessionColor(session) }} />
      <SessionPhoto session={session} className="mt-4 ml-3 size-16 sm:ml-4 sm:size-20" />
      <div className="grid min-w-0 flex-1 gap-1 p-4 pl-3 sm:grid-cols-[9rem_1fr_auto] sm:items-start sm:gap-4 sm:pl-4">
        <span className="font-semibold tabular-nums">{timeRange(session.startsAt, session.endsAt, zone)}</span>
        <div className="grid min-w-0 gap-1">
          <h3 id={`session-${session.id}`} className="text-lg font-semibold">
            <Link
              to={`/members/schedule/${session.id}`}
              data-card
              className="group-hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
            >
              {session.title}
            </Link>
          </h3>
          <p className="flex flex-wrap gap-x-4 gap-y-1 items-center text-sm">
            <TypeLabels types={session.sessionTypes} />
            <CocreationBadge cocreation={session.cocreation} />
            <SeriesBadge recurring={session.recurring} />
            {session.theme && <span>Theme: {session.theme}</span>}
            {session.city && <span>In person, {session.city}</span>}
          </p>
          {session.hosts.length > 0 && <p className="text-sm">With {session.hosts.join(", ")}</p>}
          {session.description && <About session={session} />}
        </div>
        {hosting ? (
          <div className="relative z-10 mt-2 justify-self-start sm:mt-0">
            <Link
              to={`/members/host/${session.id}`}
              className="inline-block rounded border border-[#15383F] px-4 py-2 font-semibold dark:border-[#8CC7D3]"
              aria-label={`Edit ${session.title}`}
            >
              Edit
            </Link>
          </div>
        ) : canRsvp && (
          <div className="relative z-10 mt-2 justify-self-start sm:mt-0">
            <RsvpButton sessionId={session.id} status={session.myRsvp} title={session.title} />
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * About this session on the card: two lines, and a Read more button that opens the full text in
 * place, so members can read it without leaving the schedule. The button and the opened text sit
 * above the card's link, so clicking them, or links in the text, doesn't open the session's page.
 */
function About({ session }: { session: ScheduledSession }) {
  const [open, setOpen] = useState(false);
  const id = `about-${session.id}`;
  const preview = useRef<HTMLParagraphElement>(null);
  // A guess for the server's render; the browser then checks whether the two lines cut anything off.
  const [long, setLong] = useState(session.description!.length > 140);
  useEffect(() => {
    const measure = () => {
      const p = preview.current;
      if (p) setLong(p.scrollHeight > p.clientHeight + 1);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [session.description]);
  return (
    <div className="mt-1 text-sm">
      {open ? (
        // Sessions written before formatting was added have only plain text.
        <div id={id} className="relative z-10 cursor-auto rounded-md bg-[#F4F7F7] p-3 dark:bg-[#0F1C1E]">
          {session.descriptionDoc ? (
            <RichText doc={session.descriptionDoc} />
          ) : (
            <p className="whitespace-pre-line leading-relaxed">{session.description}</p>
          )}
        </div>
      ) : (
        <p id={id} ref={preview} className="line-clamp-2">{session.description}</p>
      )}
      {long && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="relative z-10 mt-1 font-semibold underline"
        >
          {open ? "Show less" : "Read more"}
          <span className="sr-only"> about {session.title}</span>
        </button>
      )}
    </div>
  );
}

/**
 * Switches between every session, the viewer's RSVPs (CAL-7) and the sessions they host. Switching
 * clears the search and filters.
 */
function ScheduleToggle({ view }: { view: ScheduleView }) {
  const [params] = useSearchParams();
  const href = (target: ScheduleView) =>
    keptHref(params, (next) => {
      if (target === "all") next.delete("view");
      else next.set("view", target);
    });
  const tab = (active: boolean) =>
    `flex items-center justify-center rounded-md px-2 py-2 text-center text-sm font-semibold sm:px-4 sm:text-base ${active ? "bg-[#15383F] text-[#F3E6D7] dark:bg-[#F3E6D7] dark:text-[#15383F]" : "hover:bg-black/5 dark:hover:bg-white/10"}`;
  return (
    <nav aria-label="Which schedule" className="grid w-full grid-cols-3 sm:w-auto gap-1 rounded-lg sm:inline-grid border border-[#C9DADC] bg-white p-1 dark:border-[#24363B] dark:bg-[#12201F]">
      {VIEWS.map(({ value, label }) => (
        <Link key={value} to={href(value)} className={tab(view === value)} aria-current={view === value ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Switches between the list, 3 Day and Monthly layouts (CAL-1), keeping the schedule and clearing
 * the search and filters. The link always names the layout, so the loader saves it as the member's pick.
 */
function LayoutTabs({ layout }: { layout: ScheduleLayout }) {
  const [params] = useSearchParams();
  const href = (target: ScheduleLayout) =>
    keptHref(params, (next) => {
      next.set("layout", target);
      if (target === "list") next.delete("date");
    });
  const tab = (active: boolean) =>
    `flex items-center justify-center rounded-md px-3 py-1.5 text-center text-sm font-semibold sm:px-4 ${active ? "bg-[#15383F] text-[#F3E6D7] dark:bg-[#F3E6D7] dark:text-[#15383F]" : "hover:bg-black/5 dark:hover:bg-white/10"}`;
  return (
    <nav aria-label="Layout" className="grid w-full grid-cols-3 gap-1 rounded-lg border border-[#C9DADC] bg-white p-1 sm:inline-grid sm:w-auto dark:border-[#24363B] dark:bg-[#12201F]">
      {LAYOUTS.map(({ value, label }) => (
        <Link key={value} to={href(value)} className={tab(layout === value)} aria-current={layout === value ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

function TimeZoneLine({ zone, now, timeZones }: { zone: string; now: Date; timeZones: string[] }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer">
        Times are shown in <strong>{zoneName(zone)}</strong> ({zoneAbbreviation(zone, now)}).{" "}
        <span className="underline">Change</span>
      </summary>
      <Form method="post" className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="timeZone" className="block text-sm font-medium">Show times in</label>
          <select id="timeZone" name="timeZone" defaultValue={zone} className="mt-1 rounded border border-[#9DB5B9] bg-white px-3 py-2 dark:border-[#3A5359] dark:bg-[#0F1C1E]">
            {timeZones.map((name) => <option key={name} value={name}>{zoneName(name)}</option>)}
          </select>
        </div>
        <button type="submit" className={primaryButton}>
          Save
        </button>
      </Form>
    </details>
  );
}

/**
 * Search and filters, closed until the member opens them so the schedule comes first. They stay
 * open while any are applied.
 */
function Filters({ filters }: { filters: Route.ComponentProps["loaderData"]["filters"] }) {
  const submit = useSubmit();
  const [params] = useSearchParams();
  const field = "w-full rounded border border-[#9DB5B9] bg-white px-3 py-2 dark:border-[#3A5359] dark:bg-[#0F1C1E]";
  const label = "mb-1 block text-sm font-medium";
  const applied = [filters.keyword, filters.theme, filters.sessionType, filters.past, filters.cocreationOnly].filter(Boolean).length;
  return (
    <details open={applied > 0} className="group mt-4 rounded-lg border border-[#C9DADC] bg-white dark:border-[#24363B] dark:bg-[#12201F]">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 font-semibold [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">▸</span>
        Search and filters
        {applied > 0 && <span className="text-sm font-normal">({applied} applied)</span>}
      </summary>
      <Form
        method="get"
        role="search"
        className="grid gap-4 border-t border-[#C9DADC] p-4 dark:border-[#24363B]"
        // Dropdowns and the checkbox apply as soon as they change; the search waits for Enter or the button.
        onChange={(event) => {
          const target = event.target as unknown as HTMLInputElement;
          if (target.tagName === "SELECT" || target.type === "checkbox") submit(event.currentTarget);
        }}
      >
        {filters.view !== "all" && <input type="hidden" name="view" value={filters.view} />}
        <input type="hidden" name="layout" value={filters.layout} />
        {filters.layout !== "list" && <input type="hidden" name="date" value={filters.date} />}
        <div>
          <label htmlFor="q" className={label}>Search</label>
          <div className="flex gap-2">
            <input id="q" name="q" type="search" defaultValue={filters.keyword ?? ""} placeholder="Title, host or description" className={`${field} min-w-0 flex-1`} />
            <button type="submit" className={`${primaryButton} shrink-0`}>Search</button>
          </div>
        </div>
        <div className={`grid gap-4 ${filters.layout === "list" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          <div>
            <label htmlFor="theme" className={label}>Theme</label>
            <select id="theme" name="theme" defaultValue={filters.theme ?? ""} className={field}>
              <option value="">All themes</option>
              {THEMES.map((theme) => <option key={theme}>{theme}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="type" className={label}>Session type</label>
            <select id="type" name="type" defaultValue={filters.sessionType ?? ""} className={field}>
              <option value="">All types</option>
              {SESSION_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </div>
          {/* The calendar layouts pick their days with their own Previous and Next. */}
          {filters.layout === "list" && (
            <div>
              <label htmlFor="when" className={label}>When</label>
              <select id="when" name="when" defaultValue={filters.past ? "past" : ""} className={field}>
                <option value="">Upcoming</option>
                <option value="past">Past</option>
              </select>
            </div>
          )}
        </div>
        <label className="flex items-center gap-2 justify-self-start">
          <input type="checkbox" name="cocreation" value="1" defaultChecked={filters.cocreationOnly} className="size-4" />
          Only co-creation meetings
        </label>
        {[...params.keys()].some((key) => !KEPT_PARAMS.includes(key)) && (
          <Link to={keptHref(params)} className="justify-self-start text-sm underline">
            Clear search and filters
          </Link>
        )}
      </Form>
    </details>
  );
}

/** What the colors mean: one per session type, in a compact row. */
function Legend() {
  return (
    <ul aria-label="Session type colors" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {SESSION_TYPES.map((type) => (
        <li key={type.value}><TypeLabel type={type.value} /></li>
      ))}
    </ul>
  );
}
