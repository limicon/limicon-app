import { useState } from "react";
import { data, Link, redirect } from "react-router";

import { primaryButton, secondaryButton } from "~/components/admin-ui";
import { CoCreationForm } from "~/components/co-creation-input";
import { HarvestQuestions, HostQuestions, required } from "~/components/feedback-questions";
import { IncidentForm } from "~/components/incident-form";
import { LinkedText } from "~/components/linked-text";
import { ContentQuestions } from "~/components/session-content-questions";
import { SessionEditor } from "~/components/session-editor";
import { StitchFields } from "~/components/stitch-ui";
import { ShareFormButton } from "~/components/share-form-button";
import { servicesContext } from "~/context";
import { zoneName } from "~/lib/format-time";
import { FORMS, isFormId, type FormId, type Wording } from "~/lib/form-wording";
import { asksForAdmins, hasRequired, type FormAdditions } from "~/lib/form-builder";
import { listTaggableAdmins } from "~/lib/incidents.server";
import { FEEDBACK_FORM_IDS } from "~/lib/feedback";
import { anyRequired } from "~/lib/form-required";
import { getMemberForm } from "~/lib/form-wording.server";
import { getOwnProfile } from "~/lib/profiles.server";
import { BLANK_SESSION } from "~/lib/session-form";
import { getSiteDocument, lastUpdatedLabel } from "~/lib/site-documents.server";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { instantToZoned, timeZoneNames } from "~/lib/zoned-time";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/form-preview";

/** Needs the `settings` privilege (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData ? FORMS[loaderData.id].title : "Form"} · Admin · Limicon` }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const id = params.form;
  if (!isFormId(id)) throw data("Not found", { status: 404 });
  // The contact form is on the public website, on its own paper, so viewing it opens it there.
  if (id === "contact") throw redirect(FORMS.contact.memberPath);
  const services = context.get(servicesContext);
  const db = services.db();
  const [{ wording, additions }, { edition }, conduct, { zone }, profile] = await Promise.all([
    getMemberForm(db, id),
    services.membership(),
    id === "incident" ? getSiteDocument(db, "conduct") : null,
    getViewerZone(db, services.viewer!.userId, request.headers.get("Cookie")),
    id === "stitchfest" ? getOwnProfile(db, services.viewer!.userId) : null,
  ]);
  return {
    id,
    wording,
    additions,
    year: edition?.year ?? null,
    lastDay: edition?.lastDay ?? null,
    timeZones: id === "host-session" ? timeZoneNames() : [],
    conduct: conduct?.body ?? null,
    conductUpdated: conduct?.body ? lastUpdatedLabel(conduct.updatedAt) : null,
    email: services.viewer!.email ?? null,
    name: [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || "Your name",
    zone: zoneName(zone),
    today: instantToZoned(new Date(), zone).date,
    admins: asksForAdmins(id, additions) ? await listTaggableAdmins(db) : [],
  };
}

/**
 * A form as members see it, in its current wording. Admins can fill it in to try it, but nothing
 * is sent, saved or uploaded.
 */
export default function AdminFormPreview({ loaderData }: Route.ComponentProps) {
  const { id, wording, additions } = loaderData;
  const form = FORMS[id];
  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">{form.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/admin/forms/${id}`} className={primaryButton}>Edit</Link>
          <ShareFormButton title={form.title} path={form.memberPath} />
        </div>
      </div>
      <p className="mt-3 max-w-[68ch] rounded-lg bg-brand-e3eef0 px-4 py-3 text-sm font-medium dark:bg-brand-24363b">
        A preview of what members see. Try any answer: nothing is sent or saved.
      </p>
      <div className="mt-6 max-w-3xl">
        <FormBody id={id} wording={wording} additions={additions} loaderData={loaderData} />
      </div>
    </>
  );
}

function FormBody({
  id,
  wording,
  additions,
  loaderData,
}: {
  id: FormId;
  wording: Wording;
  additions: FormAdditions;
  loaderData: Route.ComponentProps["loaderData"];
}) {
  if (id === "host-session") {
    return (
      <>
        <h2 className="mb-2 text-2xl font-semibold">Host a new session</h2>
        <p className="mb-6 max-w-[68ch] whitespace-pre-line"><LinkedText text={wording.intro!} /></p>
        <SessionEditor
          initial={BLANK_SESSION}
          status="new"
          year={loaderData.year}
          timeZones={loaderData.timeZones}
          hostId={null}
          lastDay={loaderData.lastDay}
          wording={wording}
          additions={additions}
          preview
        />
      </>
    );
  }
  if (id === "incident") return <IncidentForm {...loaderData} wording={wording} additions={additions} errors={{}} preview />;
  if (id === "stitchfest") {
    return (
      <form className="grid gap-6" noValidate onSubmit={(event) => event.preventDefault()}>
        <StitchFields wording={wording} additions={additions} name={loaderData.name} email={loaderData.email} preview />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled className={`${primaryButton} opacity-60`}>Submit</button>
          <span className="text-sm">This is a preview, so nothing here is saved.</span>
        </div>
      </form>
    );
  }
  if (id === "co-creation") {
    return (
      <>
        <h2 className="text-xl font-semibold">{wording.title}</h2>
        <CoCreationForm wording={wording} additions={additions} preview />
      </>
    );
  }
  return <FeedbackPreview kind={id === "host-feedback" ? "host" : id === "session-content" ? "content" : "harvest"} wording={wording} additions={additions} />;
}

function FeedbackPreview({ kind, wording, additions }: { kind: "host" | "harvest" | "content"; wording: Wording; additions: FormAdditions }) {
  const [, setRecording] = useState(false);
  const props = { wording, additions, saved: null, errors: {}, onBusy: setRecording, preview: true };
  return (
    <>
      <p className="max-w-[68ch] whitespace-pre-line"><LinkedText text={wording.intro!} /></p>
      <p className="mt-4">
        <span className="font-semibold">An example session</span>
        <span className="block text-sm opacity-80">Members see the session's title and time here.</span>
      </p>
      <p className="mt-4 text-sm">
        {kind === "host" || hasRequired(additions) || anyRequired(FEEDBACK_FORM_IDS[kind], additions) ? <>{required} marks a question that needs an answer before you submit.</> : "Every question is optional."}
      </p>
      <form className="mt-6 grid gap-6" noValidate onSubmit={(event) => event.preventDefault()}>
        {kind === "host" ? <HostQuestions {...props} /> : kind === "content" ? <ContentQuestions {...props} /> : <HarvestQuestions {...props} />}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled className={`${primaryButton} opacity-60`}>Submit</button>
          <button type="button" disabled className={`${secondaryButton} py-2 opacity-60`}>Save as draft</button>
          <span className="text-sm">This is a preview, so nothing here is saved.</span>
        </div>
      </form>
    </>
  );
}
