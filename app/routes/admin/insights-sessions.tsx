import { formatWhen } from "~/components/admin-ui";
import { CountedNote, FunnelView, InsightFilterBar, RefusedFieldList } from "~/components/insights-ui";
import { DemandSection } from "~/components/insight-demand";
import { servicesContext } from "~/context";
import { getDemand } from "~/lib/insight-demand.server";
import { getAttendingHelp, getFunnel, getHostingHelp, getRefusedFields } from "~/lib/insight-funnels.server";
import { fieldLabel } from "~/lib/insight-labels";
import { readInsightRequest } from "~/lib/insight-request.server";
import { TEAM_ZONE } from "~/lib/insights";
import type { Route } from "./+types/insights-sessions";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Sessions · Insights · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, edition, filters, recording } = await readInsightRequest(context.get(servicesContext), request);
  const recorded = recording.since !== null && !recording.over;
  const [hosting, attending, help, refused, attendingHelp, demand] = await Promise.all([
    getFunnel(db, "hosting", edition.id, filters, recording),
    getFunnel(db, "attending", edition.id, filters, recording),
    getHostingHelp(db, edition.id),
    recorded ? getRefusedFields(db, edition.id, "session", filters) : null,
    recorded ? getAttendingHelp(db, edition.id, filters) : null,
    getDemand(db, edition.id, filters),
  ]);
  return {
    year: edition.year, filters, recording, hosting: hosting.funnel, attending: attending.funnel, help, attendingHelp, demand, countedAt: new Date(),
    refused: refused && { ...refused, fields: refused.fields.map((f) => ({ label: fieldLabel(f.field), people: f.people })) },
  };
}

/** Where hosts stop, where members stop on the way into a session, and which sessions are wanted (docs/feature-analytics.md → Hosting, Attending). */
export default function InsightsSessions({ loaderData }: Route.ComponentProps) {
  const { year, filters, recording, hosting, attending, help, refused, attendingHelp, demand, countedAt } = loaderData;
  const chosen = filters.from || filters.to;
  return (
    <>
      <p className="mb-4 max-w-[68ch]">Where hosts and members stop on the way to a Limicon {year} session, and which sessions people want. Nobody is named.</p>
      <InsightFilterBar key={JSON.stringify(filters)} filters={filters} download="sessions" />
      <CountedNote recording={recording} countedAt={countedAt} />

      <FunnelView
        id="hosting-heading"
        title="Hosting a session"
        note={chosen ? "People who started on the dates chosen, and how far they've got since." : "Everyone who has started towards hosting this edition."}
        funnel={hosting}
        about={{
          saved: (
            <>
              <p>Drafts nobody has touched for 14 days: {help.oldDrafts}</p>
              {refused && <div className="mt-2"><RefusedFieldList {...refused} /></div>}
            </>
          ),
          published: help.withoutLink.length ? (
            <>
              <p>Sessions starting in the next 48 hours without a meeting link:</p>
              <ul className="mt-1 list-disc pl-5">
                {help.withoutLink.map((s) => <li key={s.id}>{s.title}, {formatWhen(s.startsAt, { dateStyle: "medium", timeStyle: "short", timeZone: TEAM_ZONE })} Toronto time</li>)}
              </ul>
            </>
          ) : <p>No session starting in the next 48 hours is without a meeting link.</p>,
        }}
      />
      <FunnelView
        id="attending-heading"
        title="Attending a session"
        note={chosen ? "Ticket holders who started on the dates chosen, and how far they've got since. RSVPs aren't a step, since joining doesn't need one." : "Ticket holders, from the schedule to a harvest. RSVPs aren't a step, since joining doesn't need one."}
        funnel={attending}
        about={attendingHelp ? {
          schedule: <p>Schedule searches that found nothing: {attendingHelp.emptySearches} times</p>,
        } : {}}
      />
      <DemandSection demand={demand} filters={filters} />
    </>
  );
}
