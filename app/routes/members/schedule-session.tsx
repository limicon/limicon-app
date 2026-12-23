import { data, Link } from "react-router";

import { RichText } from "~/components/rich-text";
import { useBrowserZone, useScheduleRefresh } from "~/components/schedule-refresh";
import { TypeLabels } from "~/components/type-label";
import { servicesContext } from "~/context";
import { fullTimeRange, zoneName } from "~/lib/format-time";
import { hiddenForms } from "~/lib/form-wording.server";
import { RsvpButton, useRsvpAndJoin } from "~/components/rsvp-button";
import { SessionPhoto } from "~/components/session-photo";
import { SeriesBadge, YearRoundBadge } from "~/components/series-badge";
import { DoubleBooked } from "~/components/double-booked";
import { useNow } from "~/components/use-now";
import { clashesWith } from "~/lib/admin-events";
import { listCommitments } from "~/lib/admin-events.server";
import { joinPath } from "~/lib/attendance";
import { canJoinNow } from "~/lib/rsvps";
import { cancelRsvp, getRsvpSummary, rsvp, type RsvpSummary } from "~/lib/rsvps.server";
import { getSessionDetails, scheduleVersion, type SessionDetails } from "~/lib/schedule.server";
import { listOtherDates } from "~/lib/sessions.server";
import { EXPERIENCE, RECORDING_AUDIENCES } from "~/lib/session-form";
import { sessionColor } from "~/lib/type-colors";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/schedule-session";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.session.title ?? "Session"} · Schedule · Limicon` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("Session not found", { status: 404 });
  const db = services.db();
  const userId = services.viewer!.userId;
  const [session, version, viewerZone, rsvps, otherDates, hidden] = await Promise.all([
    getSessionDetails(db, params.sessionId, edition.id, userId),
    scheduleVersion(db, edition.id),
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getRsvpSummary(db, params.sessionId, userId),
    listOtherDates(db, params.sessionId, true),
    hiddenForms(db),
  ]);
  if (!session) throw data("Session not found", { status: 404 });
  const isAdmin = (await services.privileges()).has("admin");
  const booked = await listCommitments(db, userId, { from: session.startsAt, to: session.endsAt }, isAdmin);
  const clashes = clashesWith({ ...session, key: session.id }, booked);
  // A finished session links to the form its viewer fills in, unless admins hid that form.
  const feedbackForm = session.viewerHosts ? (hidden.includes("host-feedback") ? null : "host") : hidden.includes("harvest") ? null : "harvest";
  // Shown in full, for members who want to copy it into their own calendar or notes.
  const joinUrl = session.canJoin ? new URL(joinPath(session.id), request.url).toString() : null;
  return {
    session, clashes, version, viewerZone, rsvps, otherDates, feedbackForm, joinUrl,
    canEdit: session.viewerHosts || isAdmin, year: edition.year, now: new Date(),
  };
}

/**
 * RSVPs or cancels, for the signed-in member (CAL-5). `join` RSVPs and returns the Join link,
 * which only members with a place get.
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const userId = services.viewer!.userId;
  const sessionId = params.sessionId;
  if (form.get("intent") === "cancel") {
    await cancelRsvp(services.db(), { sessionId, userId });
    return { outcome: "cancelled" };
  }
  const outcome = await rsvp(services.db(), { sessionId, userId });
  if (outcome === "not-found") throw data("Session not found", { status: 404 });
  if (outcome === "full") services.track("rsvp_refused", {}, { sessionId });
  const invite = outcome === "registered" && services.settings.calendarInvites;
  if (form.get("intent") !== "join") return { outcome, invite };
  const { edition } = await services.membership();
  const session = edition && (await getSessionDetails(services.db(), sessionId, edition.id, userId));
  return { outcome, invite, joinLink: session?.canJoin ? joinPath(sessionId) : null };
}

const label = <T extends { value: string; label: string }>(options: readonly T[], value: string) =>
  options.find((option) => option.value === value)?.label ?? value;

export default function ScheduleSession({ loaderData }: Route.ComponentProps) {
  const { session, clashes, version, viewerZone, rsvps, otherDates, feedbackForm, joinUrl, canEdit, year } = loaderData;
  const now = useNow(loaderData.now);
  const full = rsvps.capacity !== null && rsvps.registered >= rsvps.capacity;
  const finished = new Date(session.endsAt).getTime() <= now;
  useScheduleRefresh(version);
  useBrowserZone(viewerZone.source, viewerZone.zone);

  const inPerson = session.sessionTypes.includes("in_person");
  const hostZoneDiffers = session.timeZone !== viewerZone.zone;
  const recording =
    session.privacy === "private"
      ? "Not recorded"
      : `Recorded, shared with ${
          session.privacy === "members" ? (year ? `Limicon ${year} members` : "Limicon members") : label(RECORDING_AUDIENCES, session.privacy).toLowerCase()
        }`;

  return (
    <article>
      <p>
        <Link to="/members/schedule" className="underline">Back to the schedule</Link>
      </p>
      <div className="mt-4 flex gap-4">
        <span aria-hidden="true" className="w-1.5 shrink-0 rounded-full" style={{ background: sessionColor(session) }} />
        <SessionPhoto session={session} className="size-24 sm:size-40" />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold break-words sm:text-3xl">{session.title}</h1>
          <p className="mt-2 text-lg">{fullTimeRange(session.startsAt, session.endsAt, viewerZone.zone)}</p>
          {hostZoneDiffers && (
            <p className="text-sm">
              Host's time: {fullTimeRange(session.startsAt, session.endsAt, session.timeZone)} ({zoneName(session.timeZone)})
            </p>
          )}
          {session.hosts.length > 0 && <p className="mt-2">With {session.hosts.join(", ")}</p>}
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 items-center">
            <TypeLabels types={session.sessionTypes} />
            <SeriesBadge recurring={session.recurring} />
            <YearRoundBadge yearRound={session.yearRound} />
          </p>
        </div>
      </div>
      {!finished && <DoubleBooked clashes={clashes} booked={session.viewerHosts || rsvps.mine === "registered"} className="mt-4 !text-base w-fit" />}

      <section className="mt-6 grid gap-3 rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f" aria-labelledby="rsvp">
        <h2 id="rsvp" className="font-semibold">Going</h2>
        <p>
          {rsvps.capacity === null
            ? `${rsvps.registered} going`
            : `${rsvps.registered} of ${rsvps.capacity} places taken`}
          {/* Hosts are going without RSVPs, and don't take places. */}
          {session.hosts.length > 0 && `, plus ${session.hosts.length === 1 ? "the host" : `${session.hosts.length} hosts`}`}
          {rsvps.waitlisted > 0 && ` · ${rsvps.waitlisted} on the waitlist`}
        </p>
        {finished ? (
          <p className="text-sm">
            This session has finished.{" "}
            {/* Any member may harvest a session, RSVP or not; its hosts give host feedback instead. */}
            {feedbackForm === "host" && (
              <Link to={`/members/feedback/host/${session.id}`} className="font-semibold underline">Fill in Session Host Feedback</Link>
            )}
            {feedbackForm === "harvest" && (
              <Link to={`/members/feedback/harvest/${session.id}`} className="font-semibold underline">Share your Session Harvest</Link>
            )}
          </p>
        ) : (
          <RsvpButton
            sessionId={session.id}
            status={rsvps.mine}
            title={session.title}
            full={full}
            waitlistEnabled={rsvps.waitlistEnabled}
            // An online session's RSVP button is under How to join, where its link appears.
            hideRsvp={!inPerson}
          />
        )}
        {rsvps.mine === "waitlisted" && !finished && (
          <p className="text-sm">If a place opens, you'll move up automatically.</p>
        )}
      </section>

      <section className="mt-6 rounded-lg border border-brand-c9dadc bg-white p-5 dark:border-brand-24363b dark:bg-brand-12201f" aria-labelledby="where">
        <h2 id="where" className="font-semibold">{inPerson ? "Where" : "How to join"}</h2>
        {inPerson ? (
          <p className="mt-1">{[session.city, session.venueNote].filter(Boolean).join(" · ") || "Location coming soon."}</p>
        ) : (
          <HowToJoin key={session.id} session={session} joinUrl={joinUrl} rsvps={rsvps} full={full} now={now} />
        )}
      </section>

      {(session.descriptionDoc || session.description) && (
        <section className="mt-6" aria-labelledby="about">
          <h2 id="about" className="text-xl font-semibold">About this session</h2>
          {session.descriptionDoc ? (
            <RichText doc={session.descriptionDoc} className="mt-2" />
          ) : (
            <p className="mt-2 whitespace-pre-line">{session.description}</p>
          )}
        </section>
      )}
      {session.intention && (
        <section className="mt-6" aria-labelledby="intention">
          <h2 id="intention" className="text-xl font-semibold">Intention</h2>
          <p className="mt-2 whitespace-pre-line">{session.intention}</p>
        </section>
      )}

      {otherDates.length > 0 && (
        <section className="mt-6" aria-labelledby="also-on">
          <h2 id="also-on" className="text-xl font-semibold">Also on</h2>
          <p className="text-sm">This session repeats. Each date has its own RSVPs.</p>
          <ul className="mt-2 grid gap-1">
            {otherDates.map((date) => (
              <li key={date.id}>
                <Link to={`/members/schedule/${date.id}`} className="underline">
                  {fullTimeRange(date.startsAt!, date.endsAt!, viewerZone.zone)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6" aria-labelledby="good-to-know">
        <h2 id="good-to-know" className="text-xl font-semibold">Good to know</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>{recording}</li>
          {session.experience.map((flag) => (
            <li key={flag}>{label(EXPERIENCE, flag)}</li>
          ))}
        </ul>
      </section>

      {canEdit && !finished && (
        <p className="mt-8">
          <Link to={`/members/host/${session.id}`} className="rounded-lg border border-brand-15383f px-4 py-2 font-semibold dark:border-brand-8cc7d3">
            Edit this session
          </Link>
        </p>
      )}
    </article>
  );
}

/**
 * An online session's Join link, for members going to it and its hosts. Anyone else gets the
 * RSVP button, and the link takes its place once they have a place. From 15 minutes before the
 * start, the button also opens the meeting.
 */
function HowToJoin({ session, joinUrl, rsvps, full, now }: {
  session: SessionDetails;
  joinUrl: string | null;
  rsvps: RsvpSummary;
  full: boolean;
  now: number;
}) {
  const rsvpAndJoin = useRsvpAndJoin(session.id);

  if (joinUrl) {
    return (
      <div className="mt-2 grid justify-items-start gap-2">
        <a
          href={joinUrl}
          target="_blank"
          rel="noreferrer"
          className="rounded-lg bg-brand-15383f px-4 py-2 font-semibold text-warm-f3e6d7 dark:bg-warm-f3e6d7 dark:text-brand-15383f"
          aria-label={`Join ${session.title}`}
        >
          Join the session
        </a>
        <p className="text-sm break-all">Link: {joinUrl}</p>
        {session.privacy === "participants" && rsvps.mine !== "hosting" && (
          <p className="text-sm">The recording is only for people who come. Join through this link, and it will open for you afterward.</p>
        )}
      </div>
    );
  }
  if (rsvps.mine === "registered" || rsvps.mine === "hosting") return <p className="mt-1">Link coming soon.</p>;
  if (new Date(session.endsAt).getTime() <= now) return <p className="mt-1">This session has finished.</p>;
  if (rsvps.mine === "waitlisted") return <p className="mt-1">The link will be here if a place opens for you.</p>;

  return (
    <div className="mt-2 grid justify-items-start gap-3">
      <p>{session.hasMeetingLink ? "RSVP to get the link." : "The link is coming soon. RSVP, and it will be here when it's ready."}</p>
      {session.hasMeetingLink && !full && canJoinNow(session, now) ? (
        <>
          <button
            type="button"
            onClick={rsvpAndJoin.join}
            disabled={rsvpAndJoin.busy}
            aria-label={`RSVP and Join ${session.title}`}
            className="rounded-lg bg-brand-15383f px-4 py-2 font-semibold text-warm-f3e6d7 disabled:opacity-60 dark:bg-warm-f3e6d7 dark:text-brand-15383f"
          >
            {rsvpAndJoin.busy ? "Joining…" : "RSVP and Join"}
          </button>
          {rsvpAndJoin.full && <span role="alert" className="text-sm font-medium">That session just filled up.</span>}
        </>
      ) : (
        <RsvpButton sessionId={session.id} status={rsvps.mine} title={session.title} full={full} waitlistEnabled={rsvps.waitlistEnabled} />
      )}
    </div>
  );
}
