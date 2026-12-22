import { useEffect, useRef } from "react";
import { Link, redirect } from "react-router";

import { card } from "~/components/admin-ui";
import { IncidentForm } from "~/components/incident-form";
import { servicesContext } from "~/context";
import { zoneName } from "~/lib/format-time";
import { asksForAdmins, readAddedAnswers } from "~/lib/form-builder";
import { isRequired } from "~/lib/form-required";
import { getShownForm } from "~/lib/form-wording.server";
import { parseIncident, taggedAdmins, withTags } from "~/lib/incidents";
import { listTaggableAdmins, readIncidentTags, submitIncident } from "~/lib/incidents.server";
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
    getShownForm(db, "incident"),
  ]);
  return {
    wording,
    additions,
    // Only a form with a Tag admins question lists who the admins are.
    admins: asksForAdmins("incident", additions) ? await listTaggableAdmins(db) : [],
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
  const { additions } = await getShownForm(db, "incident");
  // Questions admins hid or deleted aren't asked.
  const parsed = parseIncident(form, zone, new Date(), { removed: additions.hidden, needed: (key) => isRequired("incident", additions, key) });
  const admins = asksForAdmins("incident", additions) ? await listTaggableAdmins(db) : [];
  const added = readAddedAnswers("incident", additions, form, { admins });
  // Admins tagged in a Tag admins question never see the report.
  const read = parsed.ok ? await readIncidentTags(db, parsed.value, form) : null;
  const tagged = parsed.ok ? withTags(parsed.value, read!.tags, taggedAdmins(added.answers), read!.lost) : parsed;
  if (!tagged.ok || Object.keys(added.errors).length) return { errors: { ...(tagged.ok ? {} : tagged.errors), ...added.errors } };
  await submitIncident(db, userId, { ...tagged.value, added: added.answers });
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
      <p>Limicon's admins can now read it, except anyone you asked us to hide it from. Your account helps us keep Limicon welcoming and safe.</p>
      <p>To send screenshots, or to add or correct something, email {teamLink} and say it's about your incident report.</p>
      <p><Link to="/members" className="underline">Back to Home</Link></p>
    </section>
  );
}
