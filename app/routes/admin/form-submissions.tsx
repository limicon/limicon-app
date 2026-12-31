import { Link } from "react-router";

import { card, PageHeading, secondaryButton } from "~/components/admin-ui";
import { servicesContext } from "~/context";
import { customFormAdminPath } from "~/lib/custom-forms";
import { listCustomForms } from "~/lib/custom-forms.server";
import { FEEDBACK_KIND_LIST, FEEDBACK_KINDS } from "~/lib/feedback";
import { countSubmissions } from "~/lib/feedback.server";
import { FORMS } from "~/lib/form-wording";
import { countOpenIncidents } from "~/lib/incidents.server";
import { STITCHFEST_APPLICATIONS_PATH } from "~/lib/stitchfest";
import { countStitchApplications } from "~/lib/stitchfest.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/form-submissions";

/** Needs the `settings` privilege, like Forms; the forms about people need `admin` too. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("settings")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Submissions · Forms · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [{ edition }, privileges, custom] = await Promise.all([services.membership(), services.privileges(), listCustomForms(db)]);
  const isAdmin = privileges.has("admin");
  const [feedback, openIncidents] = isAdmin
    ? await Promise.all([edition ? countSubmissions(db, edition.id) : null, countOpenIncidents(db, services.viewer!.userId)])
    : [null, 0];
  const stitches = edition ? await countStitchApplications(db, edition.id) : null;
  return {
    stitches,
    isAdmin,
    feedback,
    openIncidents,
    custom: custom.map(({ slug, title, responses }) => ({ slug, title, responses })),
  };
}

type Row = { title: string; to: string; summary: string; count?: string };

/**
 * Every form's submissions in one place: the Incident Report (also in the console's menu, as it's
 * the most urgent), the forms after a session, and the forms admins made. Hosted sessions are the
 * Host a Session form's submissions, so it opens Sessions.
 */
export default function FormSubmissions({ loaderData }: Route.ComponentProps) {
  const { isAdmin, feedback, openIncidents, stitches, custom } = loaderData;
  const rows: Row[] = [
    ...(isAdmin
      ? [
          {
            title: FORMS.incident.title,
            to: "/admin/incidents",
            summary: "Reports of a tension or Code of Conduct concern.",
            count: openIncidents > 0 ? `${openIncidents} to address` : undefined,
          },
          { title: FORMS["host-session"].title, to: "/admin/sessions", summary: "Every session members put on the schedule." },
          ...FEEDBACK_KIND_LIST.map((kind) => ({
            title: FEEDBACK_KINDS[kind].title,
            to: `/admin/forms/submissions/${kind}`,
            summary: FORMS[kind === "host" ? "host-feedback" : kind === "harvest" ? "harvest" : "session-content"].summary,
            count: feedback ? plural(feedback[kind]) : "No event yet",
          })),
        ]
      : []),
    {
      title: FORMS.stitchfest.title,
      to: STITCHFEST_APPLICATIONS_PATH,
      summary: "Members' applications to present at Stitchfest, to approve or decline.",
      count: !stitches ? "No event yet" : stitches.pending > 0 ? `${stitches.pending} to approve` : plural(stitches.total),
    },
    ...custom.map((form) => ({ title: form.title, to: customFormAdminPath(form.slug, "responses"), summary: "A form made here.", count: plural(form.responses) })),
  ];
  return (
    <>
      <p>
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <div className="mt-4">
        <PageHeading title="Submissions">
          <p>What members sent on each form. Incident reports are also in the menu, since they're the most urgent.</p>
        </PageHeading>
      </div>
      <ul className="grid gap-3">
        {rows.map((row) => (
          <li key={row.to} className={`${card} flex flex-wrap items-center gap-4`}>
            <div className="min-w-0 flex-1 basis-64">
              <h2 className="text-lg font-semibold break-words">
                <Link to={row.to} className="hover:underline">{row.title}</Link>
              </h2>
              <p className="text-sm">{row.summary}</p>
            </div>
            {row.count && <span className={`text-sm font-medium ${/ to (address|approve)$/.test(row.count) ? "text-[#B3261E] dark:text-[#F2B8B5]" : ""}`}>{row.count}</span>}
            <Link to={row.to} className={`${secondaryButton} py-2`}>Open</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? "submission" : "submissions"}`;
