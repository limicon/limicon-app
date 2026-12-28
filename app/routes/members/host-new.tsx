import { Link, redirect } from "react-router";

import { LinkedText } from "~/components/linked-text";
import { SessionEditor } from "~/components/session-editor";
import { servicesContext } from "~/context";
import { getMemberForm } from "~/lib/form-wording.server";
import { saveSessionForm } from "~/lib/session-actions.server";
import { BLANK_SESSION } from "~/lib/session-form";
import { hasAcceptedGuidelines } from "~/lib/sessions.server";
import { timeZoneNames } from "~/lib/zoned-time";
import type { Route } from "./+types/host-new";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Host a new session · Members · Limicon" }];
}

/**
 * Opens only while the form is on for this member (CAL-9), and once they've accepted the
 * guidelines for this edition (SES-2).
 */
async function requireGuidelines(context: Route.LoaderArgs["context"]) {
  const services = context.get(servicesContext);
  const { edition, canHost } = await services.membership();
  if (!edition || !canHost || !(await hasAcceptedGuidelines(services.db(), services.viewer!.userId, edition.id))) {
    throw redirect("/members/host");
  }
  return { services, edition };
}

export async function loader({ context }: Route.LoaderArgs) {
  const { edition, services } = await requireGuidelines(context);
  return {
    year: edition.year,
    lastDay: edition.lastDay,
    timeZones: timeZoneNames(),
    hostId: services.viewer!.userId,
    ...(await getMemberForm(services.db(), "host-session")),
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { services } = await requireGuidelines(context);
  return saveSessionForm(request, services, null);
}

export default function HostNew({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <>
      <p>
        <Link to="/members/host" className="underline">Back to your sessions</Link>
      </p>
      <h1 className="mt-4 mb-2 text-3xl font-semibold">Host a new session</h1>
      <p className="mb-6 max-w-[68ch] whitespace-pre-line"><LinkedText text={loaderData.wording.intro!} /></p>
      <SessionEditor
        initial={actionData?.input ?? BLANK_SESSION}
        errors={actionData?.errors}
        status="new"
        year={loaderData.year}
        timeZones={loaderData.timeZones}
        hostId={loaderData.hostId}
        lastDay={loaderData.lastDay}
        wording={loaderData.wording}
        additions={loaderData.additions}
        addedErrors={actionData?.addedErrors}
      />
    </>
  );
}
