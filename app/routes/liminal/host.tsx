import { Link } from "react-router";

import { servicesContext } from "~/context";
import { fullTimeRange } from "~/lib/format-time";
import { listLiminalHosted, requireLiminalAccount } from "~/lib/liminal.server";
import type { Route } from "./+types/host";

export function meta({}: Route.MetaArgs) {
  return [{ title: "My events · Liminal Calendar" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const access = await requireLiminalAccount(services, request);
  const events = await listLiminalHosted(services.db(), access.userId);
  return {
    canHost: access.canHost,
    events,
    deleted: new URL(request.url).searchParams.has("deleted"),
    limiconUrl: services.settings.appUrl,
  };
}

/** A Liminal host's events: their own to edit here, and Limicon sessions to edit on Limicon (LIM-16). */
export default function LiminalHost({ loaderData }: Route.ComponentProps) {
  const { canHost, events, deleted, limiconUrl } = loaderData;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-semibold">My events</h1>
      {deleted && (
        <p role="status" className="mt-4">
          Deleted.
        </p>
      )}
      {!canHost ? (
        <p className="mt-4">
          Members can RSVP to any event. To add your own, ask the Liminal Calendar Manager to make you a host. Anyone who hosts a session at
          Limicon becomes a host here automatically.
        </p>
      ) : (
        <>
          <p className="mt-4">
            <Link to="/liminal/host/new" className="inline-block rounded bg-[#3E2A57] px-4 py-2 font-semibold text-white dark:bg-[#E4D6F3] dark:text-[#3E2A57]">
              Add an event
            </Link>
          </p>
          {events.length === 0 ? (
            <p className="mt-6 opacity-80">You aren't hosting any upcoming events.</p>
          ) : (
            <ul className="mt-6 grid gap-3">
              {events.map((event) => (
                <li key={event.id} className="rounded-lg border border-[#E1D5EC] bg-white p-4 dark:border-[#3A2D47] dark:bg-[#211829]">
                  {event.editionId === null ? (
                    <Link to={`/liminal/host/${event.id}`} className="font-semibold underline">
                      {event.title}
                    </Link>
                  ) : (
                    <a href={`${limiconUrl}/members/host/${event.id}`} className="font-semibold underline">
                      {event.title}
                    </a>
                  )}
                  <p className="text-sm">
                    {event.startsAt && event.endsAt ? fullTimeRange(event.startsAt, event.endsAt, event.timeZone) : "No date yet"}
                    {!event.published && " · Draft"}
                    {event.editionId !== null && " · A Limicon session: edit it on Limicon"}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </main>
  );
}
