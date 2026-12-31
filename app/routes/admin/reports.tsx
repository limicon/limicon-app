import { data, Form, Link, useNavigation } from "react-router";

import { Badge, card, formatWhen, inputClass, Notice, PageHeading, primaryButton } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { checkAddressed, HOW_ADDRESSED_MAX } from "~/lib/community";
import { mediaUrl } from "~/lib/media";
import { addressReport, listReports, type Report } from "~/lib/reports.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/reports";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Reported posts · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  return { reports: await listReports(services.db()), viewerId: services.viewer!.userId };
}

/** Marks a report addressed by the signed-in admin, with how. Nobody addresses a report about themselves. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const reportId = form.get("reportId");
  if (!isUuid(reportId)) throw data("Not found", { status: 404 });
  const checked = checkAddressed(form);
  if (!checked.ok) return { ok: false as const, reportId, problem: checked.problem };
  const saved = await addressReport(services.db(), { reportId, adminId: services.viewer!.userId, how: checked.how });
  if (!saved) return { ok: false as const, reportId: null, problem: "That report wasn't saved. Either another admin already addressed it, which the record below shows, or it's about you." };
  return { ok: true as const };
}

/** Date and time in Toronto, where Limicon is run, with the zone shown. */
const stamp = (at: Date | string) =>
  formatWhen(at, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto", timeZoneName: "short" });

/** Code of Conduct reports: the ones to address, then the lasting record of them all. */
export default function AdminReports({ loaderData, actionData }: Route.ComponentProps) {
  const { reports, viewerId } = loaderData;
  const busy = useNavigation().state !== "idle";
  const open = reports.filter((r) => !r.addressedAt);
  const problem = actionData && !actionData.ok ? actionData : null;

  return (
    <>
      <p className="mb-4">
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <PageHeading title="Reported posts">
        <p>
          Community Discussions posts and comments members reported as violating the{" "}
          <a href="/conduct" target="_blank" rel="noopener" className="underline">
            Code of Conduct<span className="sr-only"> (opens in a new tab)</span>
          </a>
          . Only admins can see this page. Nobody can address a report about themselves.
        </p>
      </PageHeading>
      {actionData?.ok && <Notice>Marked as addressed, and added to the record.</Notice>}
      {problem && !problem.reportId && <Notice tone="problem">{problem.problem}</Notice>}

      <section aria-labelledby="open-heading">
        <h2 id="open-heading" className="text-xl font-semibold">To address ({open.length})</h2>
        {open.length === 0 ? (
          <p className="mt-3">Nothing to address.</p>
        ) : (
          <ul className="mt-3 grid gap-4">
            {open.map((report) => (
              <li key={report.id} id={`report-${report.id}`} className={`${card} scroll-mt-4 target:border-[#B3261E] target:ring-2 target:ring-[#B3261E]`}>
                <p>
                  <span className="font-semibold">{report.reporterName}</span> reported a {report.kind} by{" "}
                  <Subject report={report} /> <span className="text-sm opacity-80">on {stamp(report.createdAt)}</span>
                </p>
                <blockquote className="mt-3 rounded-lg bg-brand-f4f7f7 px-3 py-2 dark:bg-brand-0f1c1e">
                  <Details report={report} />
                </blockquote>
                <p className="mt-1 text-sm opacity-80">{report.kind === "post" ? "Post" : "Comment"} written {stamp(report.writtenAt)}</p>
                {report.subjectId === viewerId ? (
                  <p className="mt-4 font-medium">This report is about you, so another admin needs to address it.</p>
                ) : <Form method="post" className="mt-4 grid gap-3">
                  <input type="hidden" name="reportId" value={report.id} />
                  <div>
                    <label htmlFor={`how-${report.id}`} className="block text-sm font-medium">How was it addressed?</label>
                    <textarea id={`how-${report.id}`} name="how" rows={2} required maxLength={HOW_ADDRESSED_MAX} className={`${inputClass} mt-1`} />
                  </div>
                  <label className="flex items-center gap-2 font-medium">
                    <input type="checkbox" name="addressed" required className="size-4" />
                    This has been addressed
                  </label>
                  {problem?.reportId === report.id && (
                    <p role="alert" className="text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem.problem}</p>
                  )}
                  <div>
                    <button type="submit" disabled={busy} className={primaryButton}>Save</button>
                  </div>
                </Form>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="record-heading" className="mt-10">
        <h2 id="record-heading" className="text-xl font-semibold">Record ({reports.length})</h2>
        <p className="mt-1 text-sm opacity-80">Every report, newest first. It stays here if the post, the comment or an account is deleted.</p>
        {reports.length === 0 ? (
          <p className="mt-3">No reports yet.</p>
        ) : (
          <div
            className="mt-3 overflow-x-auto rounded-lg border border-brand-c9dadc bg-white dark:border-brand-24363b dark:bg-brand-12201f"
            role="region"
            aria-labelledby="record-heading"
            tabIndex={0}
          >
            <table className="w-full min-w-[60rem] text-left text-sm">
              <thead className="bg-brand-eef3f3 dark:bg-brand-16262a">
                <tr>
                  {["Who it's about", "Date of violation", "Reported by", "Addressed by", "How it was addressed", "Date addressed", "Details"].map((title) => (
                    <th key={title} scope="col" className="px-3 py-2 font-semibold">{title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => (
                  <tr
                    key={report.id}
                    // An open report's anchor is its card above.
                    id={report.addressedAt ? `report-${report.id}` : undefined}
                    className="border-t border-brand-e2e8e9 align-top target:bg-brand-e6f5f6 dark:border-brand-24363b dark:target:bg-brand-15303a"
                  >
                    <td className="px-3 py-2"><Subject report={report} /></td>
                    <td className="px-3 py-2">{stamp(report.writtenAt)}</td>
                    <td className="px-3 py-2">
                      {report.reporterName}
                      <span className="block opacity-80">{stamp(report.createdAt)}</span>
                    </td>
                    <td className="px-3 py-2">{report.addressedByName ?? <Badge tone="amber">Not addressed yet</Badge>}</td>
                    <td className="max-w-60 px-3 py-2 break-words whitespace-pre-line"><LinkedText text={report.howAddressed ?? "–"} /></td>
                    <td className="px-3 py-2">{report.addressedAt ? stamp(report.addressedAt) : "–"}</td>
                    <td className="max-w-80 min-w-60 px-3 py-2">
                      <span className="mb-1 block font-semibold">{report.kind === "post" ? "Post" : "Comment"}</span>
                      <Details report={report} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/** Who a report is about, linked to their page in the console while their account exists. */
function Subject({ report }: { report: Report }) {
  return report.subjectId ? (
    <Link to={`/admin/users/${report.subjectId}`} className="font-semibold underline">{report.subjectName}</Link>
  ) : (
    <span className="font-semibold">{report.subjectName}</span>
  );
}

/** The post or comment as it read when reported, what it said before edits, and where it is now. */
function Details({ report }: { report: Report }) {
  return (
    <>
      <p className="break-words whitespace-pre-line"><LinkedText text={report.body} /></p>
      {report.imageKey && (
        <a href={mediaUrl(report.imageKey)} target="_blank" rel="noopener" className="mt-2 block w-fit">
          <img src={mediaUrl(report.imageKey)} alt={`The ${report.kind}'s picture (opens in a new tab)`} loading="lazy" className="max-h-40 rounded-lg" />
        </a>
      )}
      {report.earlierVersions.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className="cursor-pointer font-medium">Before it was edited ({report.earlierVersions.length})</summary>
          <ol className="mt-1 grid gap-2">
            {report.earlierVersions.map((version, index) => (
              <li key={index} className="border-l-2 border-brand-15383f/30 pl-3 dark:border-white/30">
                <span className="block text-xs opacity-75">Written {stamp(version.writtenAt)}</span>
                <span className="break-words whitespace-pre-line"><LinkedText text={version.body} /></span>
                {version.imageKey && (
                  <a href={mediaUrl(version.imageKey)} target="_blank" rel="noopener" className="block underline">See its picture</a>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="mt-1 text-sm">
        {report.postId && (report.kind === "post" || report.commentId) ? (
          <Link to={`/members/community?post=${report.postId}${report.commentId ? `#comment-${report.commentId}` : ""}`} className="underline">See it in Community Discussions</Link>
        ) : (
          <span className="opacity-80">Deleted from Community Discussions</span>
        )}
      </p>
    </>
  );
}
