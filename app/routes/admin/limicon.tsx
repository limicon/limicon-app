import { Link } from "react-router";

import { Badge, card, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { servicesContext } from "~/context";
import { listLimiconEvents, type LimiconEvent } from "~/lib/limicon-events.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/limicon";

/** Viewing events takes either privilege; editing and creating them takes `settings`. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings", "orders")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Limicon Events · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const [events, privileges] = await Promise.all([listLimiconEvents(services.db()), services.privileges()]);
  return { ...events, canEdit: privileges.has("settings") };
}

/** Limicon Events: every year's event, upcoming ones with View, Edit and Share, and past ones with View. */
export default function LimiconEvents({ loaderData }: Route.ComponentProps) {
  const { upcoming, past, canEdit } = loaderData;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeading title="Limicon Events" />
        {canEdit && <Link to="/admin/limicon/new" className={primaryButton}>Create new event</Link>}
      </div>
      <EventList id="upcoming" title="Upcoming events" events={upcoming} canEdit={canEdit} none="No upcoming events." />
      <EventList id="past" title="Past events" events={past} canEdit={false} none="No past events yet." />
    </>
  );
}

function EventList({ id, title, events, canEdit, none }: { id: string; title: string; events: LimiconEvent[]; canEdit: boolean; none: string }) {
  return (
    <section aria-labelledby={id} className="mb-10">
      <h2 id={id} className="mb-3 text-xl font-semibold">{title}</h2>
      {events.length === 0 ? (
        <p>{none}</p>
      ) : (
        <ul className="grid gap-3">
          {events.map((event) => (
            <li key={event.id} className={`${card} flex flex-wrap items-center gap-4`}>
              <div className="min-w-0 flex-1 basis-64">
                <h3 className="text-lg font-semibold break-words">
                  <Link to={`/admin/limicon/${event.year}/overview`} className="hover:underline">{event.name}</Link>
                  {!event.live && <span className="ml-2 align-middle"><Badge tone="gray">Not live yet</Badge></span>}
                </h3>
                <p className="text-sm">{eventDates(event)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/admin/limicon/${event.year}/overview`} aria-label={`View ${event.name}`} className={secondaryButton}>View</Link>
                {canEdit && <Link to={`/admin/limicon/${event.year}/event`} aria-label={`Edit ${event.name}`} className={secondaryButton}>Edit</Link>}
                {/* The registration page is always the current event's. */}
                {!event.ended && event.current && (
                  <Link to="/tickets" target="_blank" aria-label={`Share ${event.name}: opens its registration page in a new tab`} className={secondaryButton}>Share</Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** An event's days with the year, such as "March 7 – April 3, 2027", in the zone it starts in. */
function eventDates({ startsAt, endsAt, startTimeZone }: LimiconEvent) {
  if (!startsAt || !startTimeZone) return "No dates yet";
  return new Intl.DateTimeFormat("en-US", { timeZone: startTimeZone, dateStyle: "long" }).formatRange(new Date(startsAt), new Date(endsAt ?? startsAt));
}
