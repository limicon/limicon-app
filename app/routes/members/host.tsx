import { useEffect, useRef, useState } from "react";
import { Form, Link, redirect } from "react-router";

import { DuplicateSession } from "~/components/duplicate-session";
import { HOST_FORM_CLOSED, HostClosed, LIMICON_ENDED } from "~/components/host-closed";
import { HostGuidelinesText } from "~/components/host-guidelines-text";
import { servicesContext } from "~/context";
import { plainGmt } from "~/lib/format-time";
import { acceptGuidelines, hasAcceptedGuidelines, listHostedSessions } from "~/lib/sessions.server";
import { getEditedText, type EditedText } from "~/lib/site-documents.server";
import type { Route } from "./+types/host";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Host a session · Members · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition, canHost, ended } = await services.membership();
  const userId = services.viewer!.userId;
  // Once Limicon has ended, the closed form says so and points to Liminal Calendar instead.
  const closed = { ended, liminalUrl: services.settings.liminalUrl };
  if (!edition) return { year: null, canHost, closed, accepted: false, guidelines: null, sessions: [] };
  const accepted = await hasAcceptedGuidelines(services.db(), userId, edition.id);
  return {
    year: edition.year,
    canHost,
    closed,
    accepted,
    guidelines: accepted ? null : await getEditedText(services.db(), "host-guidelines"),
    sessions: accepted
      ? (await listHostedSessions(services.db(), userId, edition.id)).map((session) => ({
          ...session,
          ended: session.published && session.endsAt !== null && new Date(session.endsAt).getTime() <= Date.now(),
        }))
      : [],
  };
}

export async function action({ context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { edition, canHost } = await services.membership();
  if (!canHost) throw redirect("/members/host");
  if (edition) await acceptGuidelines(services.db(), services.viewer!.userId, edition.id);
  throw redirect("/members/host/new");
}

export default function Host({ loaderData }: Route.ComponentProps) {
  if (!loaderData.accepted) return loaderData.canHost ? <AcceptGuidelines year={loaderData.year} guidelines={loaderData.guidelines} /> : <FormClosed {...loaderData.closed} />;
  return <YourSessions sessions={loaderData.sessions} canHost={loaderData.canHost} ended={loaderData.closed.ended} />;
}

/** In place of the guidelines while the Host a Session form is off (CAL-9), or once Limicon has ended. */
function FormClosed({ ended, liminalUrl }: { ended: boolean; liminalUrl: string }) {
  return (
    <>
      <h1 className="text-3xl font-semibold">Host a session</h1>
      {ended ? (
        <p className="mt-3 max-w-[68ch]">
          {LIMICON_ENDED} To offer a session year-round, visit{" "}
          <a href={liminalUrl} className="underline">Liminal Calendar</a>.
        </p>
      ) : (
      <p className="mt-3 max-w-[68ch]">
        {HOST_FORM_CLOSED} Once the Organizing Team opens it, you can offer a session of your own here. Meanwhile, every
        session is on the{" "}
        <Link to="/members/schedule" className="underline">schedule</Link>.
      </p>
      )}
      <p className="mt-3">
        <Link to="/members/host/guidelines" target="_blank" className="underline">
          View Host Guidelines<span className="sr-only"> (opens in a new tab)</span>
        </Link>
      </p>
    </>
  );
}

/** The guidelines, with an Accept button that unlocks once the member has scrolled to the end. */
function AcceptGuidelines({ year, guidelines }: { year: number | null; guidelines: EditedText | null }) {
  const end = useRef<HTMLDivElement>(null);
  // Enabled in the server-rendered page, so it works without JavaScript; with it, waits for the end.
  const [reachedEnd, setReachedEnd] = useState(true);
  useEffect(() => {
    const target = end.current;
    if (!target) return;
    setReachedEnd(false);
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setReachedEnd(true);
        observer.disconnect();
      }
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <h1 className="text-3xl font-semibold">Host a session</h1>
      <p className="mt-3 max-w-[68ch]">
        Every member can host sessions throughout Limicon. Before your first session
        {year ? ` of Limicon ${year}` : ""}, please read the host guidelines to the end and accept them.
      </p>
      <div className="mt-6 max-h-[60vh] overflow-y-auto rounded-lg border border-brand-c9dadc bg-white p-6 dark:border-brand-24363b dark:bg-brand-12201f">
        <HostGuidelinesText edited={guidelines} year={year} />
        <div ref={end} aria-hidden="true" className="h-px" />
      </div>
      <Form method="post" className="mt-6 flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={!reachedEnd}
          className="rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 disabled:opacity-50 dark:bg-warm-f3e6d7 dark:text-brand-15383f"
        >
          I've read the guidelines and accept them
        </button>
        {!reachedEnd && <span className="text-sm">Scroll to the end of the guidelines to continue.</span>}
      </Form>
    </>
  );
}

function YourSessions({ sessions, canHost, ended }: { sessions: Route.ComponentProps["loaderData"]["sessions"]; canHost: boolean; ended: boolean }) {
  const newButton = "rounded-lg bg-brand-15383f px-5 py-2.5 font-semibold text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Host a session</h1>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/members/host/guidelines" target="_blank" className="underline">
            View Host Guidelines<span className="sr-only"> (opens in a new tab)</span>
          </Link>
          {canHost ? (
            <Link to="/members/host/new" className={newButton}>Host a new session</Link>
          ) : (
            <HostClosed className={newButton} reason={ended ? LIMICON_ENDED : undefined}>Host a new session</HostClosed>
          )}
        </div>
      </div>
      <h2 className="mt-8 text-xl font-semibold">Your sessions</h2>
      {sessions.length === 0 ? (
        <p className="mt-3">You haven't created a session yet.</p>
      ) : (
        <ul className="mt-4 grid gap-3">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center gap-3">
              <Link
                // An ended session can't be edited, so its link opens its page.
                to={session.ended ? `/members/schedule/${session.id}` : `/members/host/${session.id}`}
                className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-brand-c9dadc bg-white p-4 hover:border-brand-15383f dark:border-brand-24363b dark:bg-brand-12201f dark:hover:border-brand-8cc7d3"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{session.title}</span>
                  <span className="block text-sm">
                    {session.startsAt ? sessionTime(session.startsAt, session.endsAt!, session.timeZone) : "No date yet"}
                    {session.role === "co-host" ? " · Co-host" : ""}
                  </span>
                </span>
                <span
                  className={`rounded-full px-3 py-0.5 text-sm font-semibold ${
                    session.published ? "bg-[#CDEBE3] text-[#0F4A3C]" : "bg-[#F9DCBD] text-[#5A3612]"
                  }`}
                >
                  {session.ended ? "Finished" : session.published ? "On the calendar" : "Draft"}
                </span>
              </Link>
              {session.ended && canHost && <DuplicateSession sessionId={session.id} title={session.title} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A session's time in the zone its host chose, such as "Wed, Mar 17, 12:00 PM – 1:00 PM EDT". */
function sessionTime(start: Date, end: Date, timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return plainGmt(format.formatRange(new Date(start), new Date(end)));
}
