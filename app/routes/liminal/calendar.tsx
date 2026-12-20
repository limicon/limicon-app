import { Form, Link } from "react-router";

import { useBrowserZone } from "~/components/schedule-refresh";
import { SessionPhoto } from "~/components/session-photo";
import { servicesContext } from "~/context";
import { dayHeading, dayKey, timeRange, zoneAbbreviation, zoneName } from "~/lib/format-time";
import { getLiminalAccess, listLiminalEvents, type LiminalEvent } from "~/lib/liminal.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/calendar";

const NOBODY = "00000000-0000-0000-0000-000000000000";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Liminal Calendar" },
    { name: "description", content: "Gatherings, practices and conversations that run all year, between Limicons and during them." },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const query = new URL(request.url).searchParams;
  const past = query.get("when") === "past";
  const keyword = query.get("q")?.trim().slice(0, 100) || null;
  const access = await getLiminalAccess(services);
  const db = services.db();
  const [events, viewerZone] = await Promise.all([
    listLiminalEvents(db, { viewerId: access.userId, now: new Date(), past, keyword }),
    getViewerZone(db, access.userId ?? NOBODY, request.headers.get("Cookie")),
  ]);
  return { events, viewerZone, past, keyword, canHost: access.canHost, signedIn: access.signedIn };
}

/** Liminal Calendar's events, by day, in the viewer's time zone (LIM-5 to LIM-7). Guests can browse. */
export default function LiminalCalendar({ loaderData }: Route.ComponentProps) {
  const { events, viewerZone, past, keyword, canHost, signedIn } = loaderData;
  useBrowserZone(viewerZone.source, viewerZone.zone);
  const zone = viewerZone.zone;
  const days = new Map<string, LiminalEvent[]>();
  for (const event of events) {
    const key = dayKey(event.startsAt, zone);
    days.set(key, [...(days.get(key) ?? []), event]);
  }
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">{past ? "Past events" : "Upcoming events"}</h1>
          <p className="mt-1 text-sm opacity-80">
            Times are in {zoneName(zone)} ({zoneAbbreviation(zone, new Date())}).
          </p>
        </div>
        {canHost && (
          <Link to="/liminal/host/new" className="rounded-lg bg-[#3E2A57] px-4 py-2 font-semibold text-white hover:bg-[#2E1F41] dark:bg-[#E4D6F3] dark:text-[#3E2A57]">
            Add an event
          </Link>
        )}
      </div>

      <Form method="get" role="search" className="mt-6 flex flex-wrap items-center gap-3">
        {past && <input type="hidden" name="when" value="past" />}
        <label htmlFor="q" className="sr-only">
          Search events
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={keyword ?? ""}
          placeholder="Search by title, description or host"
          className="w-full max-w-sm rounded-lg border border-[#CBB9DD] bg-white px-3 py-2 dark:border-[#4A3A58] dark:bg-[#211829]"
        />
        <button type="submit" className="rounded-lg border border-[#3E2A57] px-4 py-2 font-semibold dark:border-[#CBB9DD]">
          Search
        </button>
        <Link to={past ? "/liminal" : "/liminal?when=past"} className="ml-auto underline">
          {past ? "Upcoming events" : "Past events"}
        </Link>
      </Form>

      {!signedIn && (
        <p className="mt-6 rounded-lg border border-[#CBB9DD] bg-white p-4 dark:border-[#4A3A58] dark:bg-[#211829]">
          <Link to="/liminal/sign-in" className="font-semibold underline">
            Sign in or create an account
          </Link>{" "}
          to RSVP and get the link to join. A Limicon account works here too.
        </p>
      )}

      {events.length === 0 ? (
        <p className="mt-10 opacity-80">{keyword ? "No events match your search." : past ? "No past events yet." : "No upcoming events yet."}</p>
      ) : (
        [...days].map(([key, dayEvents]) => (
          <section key={key} aria-labelledby={`day-${key}`} className="mt-10">
            <h2 id={`day-${key}`} className="border-b border-[#CBB9DD] pb-2 text-xl font-semibold dark:border-[#4A3A58]">
              {dayHeading(key)}
            </h2>
            <ul className="mt-4 grid gap-4">
              {dayEvents.map((event) => (
                <li key={event.id}>
                  <EventCard event={event} zone={zone} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}

function EventCard({ event, zone }: { event: LiminalEvent; zone: string }) {
  return (
    <article className="flex gap-4 rounded-lg border border-[#E1D5EC] bg-white p-4 dark:border-[#3A2D47] dark:bg-[#211829]">
      <SessionPhoto session={event} noLogo className="h-20 w-20 shrink-0 rounded-lg object-cover" />
      <div className="min-w-0">
        <p className="text-sm font-semibold">{timeRange(event.startsAt, event.endsAt, zone)}</p>
        <h3 className="text-lg font-semibold">
          <Link to={`/liminal/events/${event.id}`} className="hover:underline">
            {event.title}
          </Link>
        </h3>
        {event.hosts.length > 0 && <p className="text-sm opacity-80">With {event.hosts.join(", ")}</p>}
        <EventLabels event={event} />
      </div>
    </article>
  );
}

/** Small labels on an event: repeating, in person, during Limicon, and the viewer's RSVP. */
export function EventLabels({ event }: { event: Pick<LiminalEvent, "recurring" | "inPerson" | "city" | "editionId" | "myRsvp"> }) {
  const pill = "rounded-full px-2.5 py-0.5 text-xs font-semibold";
  return (
    <p className="mt-2 flex flex-wrap gap-2">
      {event.recurring && <span className={`${pill} bg-[#F1EAF8] text-[#3E2A57] dark:bg-[#33263F] dark:text-[#E4D6F3]`}>Repeats</span>}
      {event.inPerson && <span className={`${pill} bg-[#FCEBD9] text-[#5A3410] dark:bg-[#3D2A17] dark:text-[#F4D9BC]`}>In person{event.city ? ` · ${event.city}` : ""}</span>}
      {event.editionId !== null && <span className={`${pill} bg-brand-e8f1f2 text-brand-15383f dark:bg-brand-12201f dark:text-brand-e3eef0`}>During Limicon · ticket holders</span>}
      {event.myRsvp === "registered" && <span className={`${pill} bg-[#CDEBE3] text-[#0F4A3C]`}>Going</span>}
      {event.myRsvp === "waitlisted" && <span className={`${pill} bg-[#FFF1C2] text-[#4A3A00]`}>Waitlisted</span>}
      {event.myRsvp === "hosting" && <span className={`${pill} bg-[#CDEBE3] text-[#0F4A3C]`}>You're hosting</span>}
    </p>
  );
}
