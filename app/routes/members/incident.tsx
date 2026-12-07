import { useEffect, useRef } from "react";
import { Link, redirect } from "react-router";

import { card } from "~/components/admin-ui";
import { IncidentForm } from "~/components/incident-form";
import { servicesContext } from "~/context";
import { zoneName } from "~/lib/format-time";
import { readAddedAnswers } from "~/lib/form-builder";
import { getMemberForm } from "~/lib/form-wording.server";
import { parseIncident } from "~/lib/incidents";
import { submitIncident } from "~/lib/incidents.server";
import { getSiteDocument, lastUpdatedLabel } from "~/lib/site-documents.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { instantToZoned } from "~/lib/zoned-time";
import type { Route } from "./+types/incident";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Incident Report · Members · Limicon" }];
}

/** The Code of Conduct comes from the same place as its public page, so the two always match. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [conduct, { zone }, { wording, additions }] = await Promise.all([
    getSiteDocument(db, "conduct"),
    getViewerZone(db, services.viewer!.userId, request.headers.get("Cookie")),
    getMemberForm(db, "incident"),
  ]);
  return {
    wording,
    additions,
    sent: new URL(request.url).searchParams.has("sent"),
    conduct: conduct?.body ?? null,
    conductUpdated: conduct?.body ? lastUpdatedLabel(conduct.updatedAt) : null,
    email: services.viewer!.email ?? null,
    zone: zoneName(zone),
    today: instantToZoned(new Date(), zone).date,
  };
}

/** Sends the signed-in member's report to the admins. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const { zone } = await getViewerZone(db, userId, request.headers.get("Cookie"));
  const form = await request.formData();
  const parsed = parseIncident(form, zone);
  const added = readAddedAnswers("incident", (await getMemberForm(db, "incident")).additions, form);
  if (!parsed.ok || Object.keys(added.errors).length) return { errors: { ...(parsed.ok ? {} : parsed.errors), ...added.errors } };
  await submitIncident(db, userId, { ...parsed.value, added: added.answers });
  throw redirect("/members/incident?sent=1");
}

const TEAM_EMAIL ="team@limicon.org";
const teamLink = <a href={`mailto:${TEAM_EMAIL}`} className="underline">{TEAM_EMAIL}</a>;

export default function IncidentPage({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <div>
      <p className="text-sm"><Link to="/members" className="underline">← Home</Link></p>
      <h1 className="mt-2 text-3xl font-semibold">Incident Report</h1>
      {loaderData.sent ? <Sent /> : <IncidentForm {...loaderData} errors={actionData?.errors ?? {}} />}
    </div>
  );
}

function Sent() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className={`${card} mt-6 grid gap-3`}>
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none">Thank you. Your report was sent.</h2>
      <p>Limicon's admins can now read it. Your account helps us keep Limicon welcoming and safe.</p>
      <p>To send screenshots, or to add or correct something, email {teamLink} and say it's about your incident report.</p>
      <p><Link to="/members" className="underline">Back to Home</Link></p>
    </section>
  );
}
