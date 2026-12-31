import { data, Form, Link, useNavigation } from "react-router";

import { Badge, card, formatWhen, inputClass, Notice, PageHeading, primaryButton } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import { MentionPieces } from "~/components/mention-text";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { checkAddressed, HOW_ADDRESSED_MAX } from "~/lib/community";
import { incidentRows } from "~/lib/incident-answers";
import { isTaggedIn } from "~/lib/incidents";
import { addressIncident, listIncidents, type Incident } from "~/lib/incidents.server";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/incidents";

/** Admins only (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Incident reports · Admin · Limicon" }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const viewerId = services.viewer!.userId;
  return { incidents: await listIncidents(services.db(), viewerId), viewerId };
}

/** Marks an incident report addressed by the signed-in admin, with how. Nobody addresses a report they're tagged in. */
export async function action({ request, context }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const form = await request.formData();
  const incidentId = form.get("incidentId");
  if (!isUuid(incidentId)) throw data("Not found", { status: 404 });
  const checked = checkAddressed(form);
  if (!checked.ok) return { ok: false as const, incidentId, problem: checked.problem };
  const saved = await addressIncident(services.db(), { incidentId, adminId: services.viewer!.userId, how: checked.how });
  if (!saved) return { ok: false as const, incidentId: null, problem: "That report wasn't saved. Either another admin already addressed it, which the record below shows, or you're tagged in it." };
  return { ok: true as const };
}

/** Date and time in Toronto, where Limicon is run, with the zone shown. */
const stamp = (at: Date | string) =>
  formatWhen(at, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Toronto", timeZoneName: "short" });

/** Incident reports: the ones to address, then the lasting record of them all. */
export default function AdminIncidents({ loaderData, actionData }: Route.ComponentProps) {
  const { incidents, viewerId } = loaderData;
  const busy = useNavigation().state !== "idle";
  const open = incidents.filter((incident) => !incident.addressedAt);
  const addressed = incidents.filter((incident) => incident.addressedAt);
  const problem = actionData && !actionData.ok ? actionData : null;

  return (
    <>
      <p className="mb-4">
        <Link to="/admin/forms" className="underline">Back to Forms</Link>
      </p>
      <PageHeading title="Incident reports">
        <p>
          Reports members sent with the Incident Report form, to address under the{" "}
          <a href="/conduct" target="_blank" rel="noopener" className="underline">
            Code of Conduct<span className="sr-only"> (opens in a new tab)</span>
          </a>
          . Only admins can see this page. A reporter can hide a report from the people they tagged, so an admin tagged in
          it won't see it here, on the bell in Urgent tasks or in the Archive. An admin tagged in a
          report can't address it. Before contacting anyone, check what the reporter would like
          to happen next.
        </p>
      </PageHeading>
      {actionData?.ok && <Notice>Marked as addressed, and added to the record.</Notice>}
      {problem && !problem.incidentId && <Notice tone="problem">{problem.problem}</Notice>}

      <section aria-labelledby="open-heading">
        <h2 id="open-heading" className="text-xl font-semibold">To address ({open.length})</h2>
        {open.length === 0 ? (
          <p className="mt-3">Nothing to address.</p>
        ) : (
          <ul className="mt-3 grid gap-4">
            {open.map((incident) => (
              <li key={incident.id} id={`incident-${incident.id}`} className={`${card} scroll-mt-4 target:border-[#B3261E] target:ring-2 target:ring-[#B3261E]`}>
                <p>
                  <Reporter incident={incident} /> sent this report{" "}
                  <span className="text-sm opacity-80">on {stamp(incident.createdAt)}</span>
                </p>
                <Hidden incident={incident} />
                <Answers incident={incident} />
                {isTaggedIn(incident, viewerId) ? (
                  <p className="mt-6 border-t border-brand-e2e8e9 pt-4 font-medium dark:border-brand-24363b">You're tagged in this report, so another admin needs to address it.</p>
                ) : <Form method="post" className="mt-6 grid gap-3 border-t border-brand-e2e8e9 pt-4 dark:border-brand-24363b">
                  <input type="hidden" name="incidentId" value={incident.id} />
                  <div>
                    <label htmlFor={`how-${incident.id}`} className="block text-sm font-medium">How was it addressed?</label>
                    <textarea id={`how-${incident.id}`} name="how" rows={2} required maxLength={HOW_ADDRESSED_MAX} className={`${inputClass} mt-1`} />
                  </div>
                  <label className="flex items-center gap-2 font-medium">
                    <input type="checkbox" name="addressed" required className="size-4" />
                    This has been addressed
                  </label>
                  {problem?.incidentId === incident.id && (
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
        <h2 id="record-heading" className="text-xl font-semibold">Addressed ({addressed.length})</h2>
        <p className="mt-1 text-sm opacity-80">Newest first. Each report stays here even if an account is deleted.</p>
        {addressed.length === 0 ? (
          <p className="mt-3">None yet.</p>
        ) : (
          <ul className="mt-3 grid gap-4">
            {addressed.map((incident) => (
              <li key={incident.id} id={`incident-${incident.id}`} className={`${card} scroll-mt-4 target:border-brand-15383f target:ring-2 target:ring-brand-15383f dark:target:ring-brand-8cc7d3`}>
                <p>
                  <Reporter incident={incident} /> sent this report{" "}
                  <span className="text-sm opacity-80">on {stamp(incident.createdAt)}</span>{" "}
                  <Badge tone="green">Addressed</Badge>
                </p>
                <Hidden incident={incident} />
                <p className="mt-2 text-sm">
                  Addressed by <span className="font-semibold">{incident.addressedByName}</span> on {stamp(incident.addressedAt!)}
                </p>
                <p className="mt-1 break-words whitespace-pre-line"><LinkedText text={incident.howAddressed ?? ""} /></p>
                <details className="mt-3">
                  <summary className="cursor-pointer font-medium">Read the report</summary>
                  <Answers incident={incident} />
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

/** Who sent a report, linked to their page in the console while their account exists. */
function Reporter({ incident }: { incident: Incident }) {
  return incident.reporterId ? (
    <Link to={`/admin/users/${incident.reporterId}`} className="font-semibold underline">{incident.reporterName}</Link>
  ) : (
    <span className="font-semibold">{incident.reporterName}</span>
  );
}

/** Who a report is hidden from, by the names they were tagged with. */
function Hidden({ incident: i }: { incident: Incident }) {
  if (i.hiddenFrom.length === 0) return null;
  const tagged = [...i.affectedMentions, ...i.othersMentions, ...i.witnessMentions];
  const admins = (i.added ?? []).filter((a) => a.kind === "admins");
  const nameOf = (id: string) => {
    const member = tagged.find((m) => m.id === id);
    if (member) return member.name;
    const answer = admins.find((a) => a.value.includes(id));
    const names = Array.isArray(answer?.answer) ? answer.answer : [];
    return answer ? (names[answer.value.indexOf(id)] ?? "An admin") : "A member";
  };
  return (
    <p className="mt-2 text-sm">
      <Badge tone="amber">{i.private ? "Private" : "Hidden"}</Badge> Hidden from {i.hiddenFrom.map(nameOf).join(", ")}. Don't share it with them.
    </p>
  );
}

/** Every answered question, what the reporter wants first (`incidentRows`), with tags linked. */
function Answers({ incident }: { incident: Incident }) {
  return (
    <dl className="mt-4 grid gap-3">
      {incidentRows(incident).map(({ question, answer, mentions }, index) => (
        <div key={`${index}-${question}`}>
          <dt className="text-sm font-semibold">{question}</dt>
          {(Array.isArray(answer) ? answer : [answer]).map((line, n) => (
            <dd key={n} className="mt-0.5 max-w-[75ch] break-words whitespace-pre-line">
              <MentionPieces body={line} mentions={mentions ?? []} />
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}
