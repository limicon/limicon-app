import { Link, redirect } from "react-router";

import { LiminalEventForm } from "~/components/liminal-event-form";
import { servicesContext } from "~/context";
import { saveLiminalEvent } from "~/lib/liminal-actions.server";
import { requireLiminalAccount } from "~/lib/liminal.server";
import { BLANK_SESSION } from "~/lib/session-form";
import { timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/host-new";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Add an event · Liminal Calendar" }];
}

/** Liminal hosts, managers and Limicon admins add events here (LIM-15). */
async function requireHost(context: Route.LoaderArgs["context"], request: Request) {
  const services = context.get(servicesContext);
  const access = await requireLiminalAccount(services, request);
  if (!access.canHost) throw redirect("/liminal/host");
  return { services, access };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { access } = await requireHost(context, request);
  return { timeZones: timeZoneNames(), hostId: access.userId };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { services } = await requireHost(context, request);
  return saveLiminalEvent(request, services, null);
}

export default function LiminalHostNew({ loaderData, actionData }: Route.ComponentProps) {
  const initial = actionData?.input ?? { ...BLANK_SESSION, yearRound: true };
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <p>
        <Link to="/liminal/host" className="underline">
          ← My events
        </Link>
      </p>
      <h1 className="mt-4 text-3xl font-semibold">Add an event</h1>
      <LiminalEventForm
        initial={{ ...initial, plainDescription: initial.description }}
        errors={actionData?.errors ?? {}}
        timeZones={loaderData.timeZones}
        isNew
        hostId={loaderData.hostId}
      />
    </main>
  );
}
