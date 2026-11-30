import { data, Link } from "react-router";

import { card, primaryButton, secondaryButton } from "~/components/admin-ui";
import { servicesContext } from "~/context";
import { FEEDBACK_KINDS, isFeedbackKind } from "~/lib/feedback";
import { listFeedback, listOtherHarvestSessions } from "~/lib/feedback.server";
import { fullTimeRange } from "~/lib/format-time";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/feedback";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData ? FEEDBACK_KINDS[loaderData.kind].title : "Feedback"} · Members · Limicon` }];
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  if (!isFeedbackKind(params.kind)) throw data("Not found", { status: 404 });
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const [sessions, others, { zone }] = await Promise.all([
    edition ? listFeedback(db, params.kind, userId, edition.id) : Promise.resolve([]),
    edition && params.kind === "harvest" ? listOtherHarvestSessions(db, userId, edition.id) : Promise.resolve([]),
    getViewerZone(db, userId, request.headers.get("Cookie")),
  ]);
  const query = new URL(request.url).searchParams;
  return { kind: params.kind, sessions, others, zone, saved: query.has("sent") ? "submitted" : query.has("draft") ? "draft" : null };
}

/**
 * A member's forms of one kind: the ones to complete, drafts included, then the ones they've
 * submitted. Session Harvest adds the other sessions they could harvest, in the same rows.
 */
export default function FeedbackList({ loaderData }: Route.ComponentProps) {
  const { kind, sessions, others, zone, saved } = loaderData;
  const info = FEEDBACK_KINDS[kind];
  const toComplete = sessions.filter((session) => !session.submittedAt);
  const submitted = sessions.filter((session) => session.submittedAt);
  const form = (sessionId: string) => `/members/feedback/${kind}/${sessionId}`;
  return (
    <div>
      <h1 className="text-3xl font-semibold">{info.title}</h1>
      <p className="mt-2 max-w-[68ch]">{info.intro}</p>
      {saved && (
        <p role="status" className="mt-4 rounded bg-[#E3EEF0] px-4 py-3 font-medium dark:bg-[#24363B]">
          {saved === "submitted"
            ? "Thank you. Your form is submitted. You can view or edit it under Submitted forms."
            : "Your draft is saved, but not submitted yet. Come back and submit it when you're ready."}
        </p>
      )}

      <FormSection id="to-complete" title="Forms to complete">
        {toComplete.length === 0 ? (
          <p>{submitted.length > 0 ? "You have no forms to complete." : info.empty}</p>
        ) : (
          <ul className="grid gap-3">
            {toComplete.map((session) => (
              <SessionRow key={session.sessionId} session={session} zone={zone} note={session.draft ? "Draft saved, not submitted yet" : undefined}>
                <Link to={form(session.sessionId)} aria-label={`${session.draft ? "Continue your draft" : "Fill in the form"} for ${session.title}`} className={primaryButton}>
                  {session.draft ? "Continue your draft" : "Fill in the form"}
                </Link>
              </SessionRow>
            ))}
          </ul>
        )}
      </FormSection>

      {submitted.length > 0 && (
        <FormSection id="submitted" title="Submitted forms">
          <ul className="grid gap-3">
            {submitted.map((session) => (
              <SessionRow key={session.sessionId} session={session} zone={zone}>
                <Link to={`${form(session.sessionId)}/view`} aria-label={`View your form for ${session.title}`} className={secondaryButton}>View</Link>
                <Link to={form(session.sessionId)} aria-label={`Edit your form for ${session.title}`} className={secondaryButton}>Edit</Link>
              </SessionRow>
            ))}
          </ul>
        </FormSection>
      )}

      {others.length > 0 && (
        <FormSection id="others" title="Other sessions">
          <p className="-mt-1 mb-3 text-sm opacity-80">Joined a session without RSVPing? You can share a harvest for it here.</p>
          <ul className="grid gap-3">
            {others.map((session) => (
              <SessionRow key={session.sessionId} session={session} zone={zone}>
                <Link to={form(session.sessionId)} aria-label={`Fill in the form for ${session.title}`} className={primaryButton}>
                  Fill in the form
                </Link>
              </SessionRow>
            ))}
          </ul>
        </FormSection>
      )}
    </div>
  );
}

function FormSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function SessionRow({
  session,
  zone,
  note,
  children,
}: {
  session: { title: string; startsAt: Date; endsAt: Date };
  zone: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <li className={`${card} flex flex-wrap items-center justify-between gap-3`}>
      <span className="min-w-0">
        <span className="block font-semibold break-words">{session.title}</span>
        <span className="block text-sm opacity-80">{fullTimeRange(session.startsAt, session.endsAt, zone)}</span>
        {note && <span className="mt-1 block text-sm font-medium">{note}</span>}
      </span>
      <span className="flex flex-wrap items-center gap-3">{children}</span>
    </li>
  );
}
