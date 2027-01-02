import { data, Link, redirect } from "react-router";

import { LinkedText } from "~/components/linked-text";
import { SessionEditor } from "~/components/session-editor";
import { servicesContext } from "~/context";
import { getMemberForm } from "~/lib/form-wording.server";
import { saveSessionForm, sessionEditor } from "~/lib/session-actions.server";
import { BLANK_SESSION } from "~/lib/session-form";
import { getSessionToDuplicate, hasAcceptedGuidelines } from "~/lib/sessions.server";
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

/** With `?from=<session>`, the form starts with that session's answers (docs/feature-sessions.md). */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { edition, services } = await requireGuidelines(context);
  const from = new URL(request.url).searchParams.get("from");
  const original = from ? await getSessionToDuplicate(services.db(), from, await sessionEditor(services)) : null;
  if (from && !original) throw data("Session not found", { status: 404 });
  return {
    original,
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
  const { original } = loaderData;
  return (
    <>
      <p>
        <Link to="/members/host" className="underline">Back to your sessions</Link>
      </p>
      <h1 className="mt-4 mb-2 text-3xl font-semibold">Host a new session</h1>
      <p className="mb-6 max-w-[68ch] whitespace-pre-line"><LinkedText text={loaderData.wording.intro!} /></p>
      {original && (
        <div role="status" className="mb-6 rounded-lg border border-brand-8cc7d3 bg-brand-e6f5f6 p-4 text-brand-15383f">
          <p className="font-semibold">This is a copy of “{original.title}”.</p>
          <p className="mt-1">Choose a new date, change anything that's different, then publish. The first session stays as it was.</p>
        </div>
      )}
      <SessionEditor
        key={original?.id ?? "new"}
        initial={actionData?.input ?? original?.input ?? BLANK_SESSION}
        added={original?.added}
        keepTimeZone={original !== null}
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
