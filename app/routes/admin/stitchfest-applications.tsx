import { data, Form, Link, useNavigation } from "react-router";

import { card, dangerButton, formatWhen, PageHeading, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { LinkedText } from "~/components/linked-text";
import { StitchPhoto } from "~/components/stitch-ui";
import { servicesContext } from "~/context";
import { relabel } from "~/lib/form-wording";
import { getMemberForm } from "~/lib/form-wording.server";
import { LOOKING_FOR_OPTIONS, lookingForText, STITCHFEST_EVENT_PATH, STITCHFEST_PATH, type ApplicationStatus } from "~/lib/stitchfest";
import { decideStitchApplication, listStitchApplications } from "~/lib/stitchfest.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/stitchfest-applications";

/** Needs the `settings` privilege, like the other forms' responses. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Stitchfest applications · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [{ edition }, { wording }] = await Promise.all([services.membership(), getMemberForm(db, "stitchfest")]);
  const applications = edition ? await listStitchApplications(db, edition.id) : [];
  const options = relabel(LOOKING_FOR_OPTIONS, wording, "lookingFor");
  return { applications: applications.map((a) => ({ ...a, lookingFor: lookingForText(a.lookingFor, a.lookingForOther, options) })) };
}

/** Approves an application, which puts it on the members' page, or declines one, which keeps it or takes it off. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const form = await request.formData();
  const status = { approve: "approved", decline: "declined" }[String(form.get("intent"))] as "approved" | "declined" | undefined;
  if (!status) throw data("Unknown action", { status: 400 });
  if (!edition || !(await decideStitchApplication(services.db(), edition.id, form.get("id"), status, services.viewer!.userId))) {
    throw data("Not found", { status: 404 });
  }
  return { ok: true };
}

type Application = Route.ComponentProps["loaderData"]["applications"][number];

const GROUPS: { status: ApplicationStatus; heading: string; empty: string }[] = [
  { status: "pending", heading: "To approve", empty: "Nothing is waiting for approval." },
  { status: "approved", heading: "On the Stitchfest page", empty: "No applications are approved yet." },
  { status: "declined", heading: "Declined", empty: "" },
];

/** Every Stitchfest application, those waiting for an admin first. */
export default function AdminStitchfestApplications({ loaderData }: Route.ComponentProps) {
  const { applications } = loaderData;
  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6">
        <div className="min-w-0 flex-1 basis-80">
          <PageHeading title="Stitchfest applications">
            <p>
              Approve an application to put it on the members' Stitchfest page. The number beside Forms in the menu is how
              many are waiting. Members aren't told when one is declined.
            </p>
          </PageHeading>
        </div>
        <div className="mb-6 flex flex-wrap gap-2">
          <Link to={STITCHFEST_PATH} className={`${secondaryButton} py-2`}>View the page</Link>
          <Link to={STITCHFEST_EVENT_PATH} className={`${secondaryButton} py-2`}>Edit event</Link>
          <Link to="/admin/forms/stitchfest" className={`${secondaryButton} py-2`}>Edit form</Link>
        </div>
      </div>
      <div className="grid gap-8">
        {GROUPS.map(({ status, heading, empty }) => {
          const group = applications.filter((a) => a.status === status);
          if (group.length === 0 && !empty) return null;
          return (
            <section key={status} aria-labelledby={`${status}-heading`}>
              <h2 id={`${status}-heading`} className="text-xl font-semibold">
                {heading}<span className="ml-2 text-base font-normal opacity-75">{group.length}</span>
              </h2>
              {group.length === 0 ? (
                <p className="mt-3">{empty}</p>
              ) : (
                <ul className="mt-3 grid gap-3">
                  {group.map((application) => <ApplicationCard key={application.id} application={application} />)}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function ApplicationCard({ application: a }: { application: Application }) {
  const busy = useNavigation().state !== "idle";
  return (
    <li className={`${card} flex flex-wrap gap-4 sm:flex-nowrap`}>
      <StitchPhoto stitch={a} />
      <div className="grid min-w-0 flex-1 gap-3">
        <div>
          <h3 className="text-lg font-semibold wrap-anywhere">{a.title}</h3>
          <p className="text-sm wrap-anywhere">
            <span className="font-semibold">{a.name}</span>
            <span className="opacity-80">{a.email && ` · ${a.email}`} · sent {formatWhen(a.createdAt, { dateStyle: "medium", timeStyle: "short" })} UTC</span>
          </p>
        </div>
        <p className="whitespace-pre-line wrap-anywhere">{a.description}</p>
        <dl className="grid gap-3">
          <div>
            <dt className="font-medium">Looking for</dt>
            <dd className="wrap-anywhere">{a.lookingFor}</dd>
          </div>
          {a.projectLink && (
            <div>
              <dt className="font-medium">Project link</dt>
              <dd><LinkedText text={a.projectLink} /></dd>
            </div>
          )}
          {a.added.map((answer) => (
            <div key={answer.id}>
              <dt className="font-medium whitespace-pre-line">{answer.question}</dt>
              <dd className="whitespace-pre-line wrap-anywhere"><LinkedText text={Array.isArray(answer.answer) ? answer.answer.join(", ") : answer.answer} /></dd>
            </div>
          ))}
        </dl>
        {a.decidedAt && (
          <p className="text-sm opacity-80">
            {a.status === "approved" ? "Approved" : "Declined"} {formatWhen(a.decidedAt)}{a.decidedBy && ` by ${a.decidedBy}`}.
          </p>
        )}
        <Form method="post" preventScrollReset className="flex flex-wrap gap-2">
          <input type="hidden" name="id" value={a.id} />
          {a.status !== "approved" && (
            <button type="submit" name="intent" value="approve" disabled={busy} aria-label={`Approve ${a.title}`} className={primaryButton}>Approve</button>
          )}
          {a.status !== "declined" && (
            <ConfirmButton
              name="intent"
              value="decline"
              disabled={busy}
              message={
                a.status === "approved"
                  ? `Take “${a.title}” off the Stitchfest page? It moves to Declined, and you can approve it again.`
                  : `Decline “${a.title}”? It stays off the Stitchfest page, and you can approve it later.`
              }
              aria-label={`${a.status === "approved" ? "Take off the page:" : "Decline"} ${a.title}`}
              className={dangerButton}
            >
              {a.status === "approved" ? "Take off the page" : "Decline"}
            </ConfirmButton>
          )}
        </Form>
      </div>
    </li>
  );
}
