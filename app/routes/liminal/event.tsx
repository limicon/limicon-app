import { data, Form, Link, useNavigation } from "react-router";

import { RichText } from "~/components/rich-text";
import { useBrowserZone } from "~/components/schedule-refresh";
import { SessionPhoto } from "~/components/session-photo";
import { servicesContext } from "~/context";
import { fullTimeRange, zoneName } from "~/lib/format-time";
import { canRsvpTo } from "~/lib/liminal";
import { canEditLiminalEvent, getLiminalAccess, getLiminalEvent } from "~/lib/liminal.server";
import { cancelRsvp, getRsvpSummary, rsvp } from "~/lib/rsvps.server";
import { listOtherDates } from "~/lib/sessions.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { EventLabels } from "./calendar";
import type { Route } from "./+types/event";

const NOBODY = "00000000-0000-0000-0000-000000000000";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.event.title ?? "Event"} · Liminal Calendar` }];
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const access = await getLiminalAccess(services);
  const db = services.db();
  const viewerId = access.userId ?? NOBODY;
  const [event, viewerZone, rsvps, otherDates, canEdit] = await Promise.all([
    getLiminalEvent(db, params.sessionId, access.userId),
    getViewerZone(db, viewerId, request.headers.get("Cookie")),
    getRsvpSummary(db, params.sessionId, viewerId),
    listOtherDates(db, params.sessionId, true),
    access.userId ? canEditLiminalEvent(db, params.sessionId, { userId: access.userId, canEditAny: access.canEditAny }) : false,
  ]);
  if (!event) throw data("Event not found", { status: 404 });
  const now = new Date();
  return {
    event,
    viewerZone,
    rsvps,
    otherDates: otherDates.filter((date) => date.endsAt && date.endsAt > now).slice(0, 8),
    finished: event.endsAt <= now,
    signedIn: access.signedIn,
    mayRsvp: canRsvpTo(access, event),
    canEdit,
    registerUrl: `${services.settings.appUrl}/tickets`,
    limiconEditUrl: event.viewerHosts && event.editionId !== null ? `${services.settings.appUrl}/members/host/${event.id}` : null,
  };
}

/**
 * RSVPs or cancels (LIM-8). Any account may RSVP to a date after Limicon; a date during Limicon
 * is for its ticket holders (LIM-8a).
 */
export async function action({ request, context, params }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const access = await getLiminalAccess(services);
  if (!access.userId) throw data("Sign in to RSVP", { status: 401 });
  const db = services.db();
  const form = await request.formData();
  const sessionId = params.sessionId;
  if (form.get("intent") === "cancel") {
    await cancelRsvp(db, { sessionId, userId: access.userId });
    return { outcome: "cancelled" as const };
  }
  const event = await getLiminalEvent(db, sessionId, access.userId);
  if (!event) throw data("Event not found", { status: 404 });
  if (!canRsvpTo(access, event)) throw data("This date is for Limicon ticket holders", { status: 403 });
  const outcome = await rsvp(db, { sessionId, userId: access.userId });
  if (outcome === "not-found") throw data("Event not found", { status: 404 });
  return { outcome };
}

/** An event's page: when, who, what, and RSVPing; the meeting link once someone is going. */
export default function LiminalEventPage({ loaderData, actionData }: Route.ComponentProps) {
  const { event, viewerZone, rsvps, otherDates, finished, signedIn, mayRsvp, canEdit, registerUrl, limiconEditUrl } = loaderData;
  useBrowserZone(viewerZone.source, viewerZone.zone);
  const navigation = useNavigation();
  const busy = navigation.state !== "idle" && navigation.formMethod === "POST";
  const full = rsvps.capacity !== null && rsvps.registered >= rsvps.capacity;
  const button = "rounded bg-[#3E2A57] px-4 py-2 font-semibold text-white disabled:opacity-60 dark:bg-[#E4D6F3] dark:text-[#3E2A57]";
  const secondary = "rounded border border-[#3E2A57] px-4 py-2 font-semibold disabled:opacity-60 dark:border-[#CBB9DD]";
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <p>
        <Link to="/liminal" className="underline">
          ← Calendar
        </Link>
      </p>
      <SessionPhoto session={event} noLogo className="mt-4 aspect-[16/9] w-full rounded-lg object-cover" />
      <h1 className="mt-6 text-3xl font-semibold">{event.title}</h1>
      <p className="mt-2 text-lg">{fullTimeRange(event.startsAt, event.endsAt, viewerZone.zone)}</p>
      <p className="text-sm opacity-80">In {zoneName(viewerZone.zone)}</p>
      {event.hosts.length > 0 && <p className="mt-2">Hosted by {event.hosts.join(", ")}</p>}
      <EventLabels event={event} />
      {(canEdit || limiconEditUrl) && (
        <p className="mt-3">
          <a href={canEdit ? `/liminal/host/${event.id}` : limiconEditUrl!} className="font-semibold underline">
            Edit this event{canEdit ? "" : " on Limicon"}
          </a>
        </p>
      )}

      <section aria-labelledby="going" className="mt-6 grid gap-3 rounded-lg border border-[#E1D5EC] bg-white p-5 dark:border-[#3A2D47] dark:bg-[#211829]">
        <h2 id="going" className="font-semibold">
          Going
        </h2>
        <p>
          {rsvps.capacity === null ? `${rsvps.registered} going` : `${rsvps.registered} of ${rsvps.capacity} places taken`}
          {rsvps.waitlisted > 0 && ` · ${rsvps.waitlisted} on the waitlist`}
        </p>
        {finished ? (
          <p>This event has finished.</p>
        ) : rsvps.mine === "hosting" ? (
          <p className="font-semibold">You're hosting.</p>
        ) : rsvps.mine ? (
          <Form method="post" className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">{rsvps.mine === "registered" ? "You're going." : "You're on the waitlist."}</span>
            <button type="submit" name="intent" value="cancel" disabled={busy} className={secondary}>
              {rsvps.mine === "registered" ? "Cancel my RSVP" : "Leave the waitlist"}
            </button>
          </Form>
        ) : !signedIn ? (
          <p>
            <Link to={`/liminal/sign-in?next=${encodeURIComponent(`/liminal/events/${event.id}`)}`} className="font-semibold underline">
              Sign in to RSVP
            </Link>
          </p>
        ) : !mayRsvp ? (
          event.editionId !== null ? (
            <p>
              This date is during Limicon, so it's for Limicon ticket holders.{" "}
              <a href={registerUrl} className="font-semibold underline">
                Get a Limicon ticket
              </a>
            </p>
          ) : (
            <p>Your account can't RSVP right now.</p>
          )
        ) : full && !rsvps.waitlistEnabled ? (
          <p>This event is full.</p>
        ) : (
          <Form method="post">
            <button type="submit" name="intent" value="rsvp" disabled={busy} className={button}>
              {full ? "Join the waitlist" : "RSVP"}
            </button>
          </Form>
        )}
        {actionData?.outcome === "full" && <p role="alert">Sorry, the last place was just taken.</p>}
        {(rsvps.mine === "registered" || rsvps.mine === "hosting") && !finished && (
          <div>
            <h3 className="font-semibold">How to join</h3>
            {event.inPerson ? (
              <p className="mt-1 whitespace-pre-line">{[event.city, event.venueNote].filter(Boolean).join("\n") || "The host will share where it is."}</p>
            ) : event.meetingLink ? (
              <p className="mt-1">
                <a href={event.meetingLink} className="font-semibold break-all underline" rel="noopener noreferrer" target="_blank">
                  {event.meetingLink}
                </a>
              </p>
            ) : (
              <p className="mt-1">Link coming soon.</p>
            )}
          </div>
        )}
      </section>

      {(event.descriptionDoc || event.description) && (
        <section aria-labelledby="about" className="mt-6">
          <h2 id="about" className="text-xl font-semibold">
            About this event
          </h2>
          {event.descriptionDoc ? (
            <RichText doc={event.descriptionDoc} className="mt-2" />
          ) : (
            <p className="mt-2 whitespace-pre-line">{event.description}</p>
          )}
        </section>
      )}

      {otherDates.length > 0 && (
        <section aria-labelledby="other-dates" className="mt-6">
          <h2 id="other-dates" className="text-xl font-semibold">
            Other dates
          </h2>
          <ul className="mt-2 grid gap-1">
            {otherDates.map((date) => (
              <li key={date.id}>
                <Link to={`/liminal/events/${date.id}`} className="underline">
                  {fullTimeRange(date.startsAt!, date.endsAt!, viewerZone.zone)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
