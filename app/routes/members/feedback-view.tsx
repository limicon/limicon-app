import { data, Link, redirect } from "react-router";

import { card, primaryButton } from "~/components/admin-ui";
import { AnswerList, ContentAnswers } from "~/components/feedback-answers";
import { servicesContext } from "~/context";
import { FEEDBACK_FORM_IDS, FEEDBACK_KINDS, isFeedbackKind } from "~/lib/feedback";
import { formAnswers } from "~/lib/feedback-answers";
import { getMemberForm } from "~/lib/form-wording.server";
import { getHarvest, getHostFeedback, getOwedSession, getSessionContent } from "~/lib/feedback.server";
import { fullTimeRange } from "~/lib/format-time";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { voiceNoteUrl } from "~/lib/voice-notes";
import type { Route } from "./+types/feedback-view";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData ? FEEDBACK_KINDS[loaderData.kind].title : "Feedback"} · Members · Limicon` }];
}

/** The member's own submitted form. One they haven't submitted opens to fill in instead. */
export async function loader({ request, params, context }: Route.LoaderArgs) {
  if (!isFeedbackKind(params.kind)) throw data("Not found", { status: 404 });
  const { kind, sessionId } = params;
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const session = edition ? await getOwedSession(db, kind, userId, edition.id, sessionId) : null;
  if (!session) throw data("Not found", { status: 404 });
  const [{ zone }, { wording, additions }, host, harvest, content] = await Promise.all([
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getMemberForm(db, FEEDBACK_FORM_IDS[kind]),
    kind === "host" ? getHostFeedback(db, userId, sessionId) : null,
    kind === "harvest" ? getHarvest(db, userId, sessionId) : null,
    kind === "content" ? getSessionContent(db, userId, sessionId) : null,
  ]);
  if (!host && !harvest && !content) throw redirect(`/members/feedback/${kind}/${sessionId}`);
  // A question admins hid since is left out, unless it was answered.
  const hidden = additions.hidden.map((key) => wording[key]);
  return { kind, wording, hidden, session, when: fullTimeRange(session.startsAt, session.endsAt, zone), host, harvest, content };
}

export default function FeedbackView({ loaderData }: Route.ComponentProps) {
  const { kind, wording, hidden, session, when, host, harvest, content } = loaderData;
  const voiceNoteKey = (host ?? harvest)?.voiceNoteKey ?? null;
  const answers = formAnswers({ host, harvest, added: (host ?? harvest ?? content)?.added }, wording, hidden);
  return (
    <div>
      <p className="text-sm">
        <Link to={`/members/feedback/${kind}`} className="underline">← {FEEDBACK_KINDS[kind].title}</Link>
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">{FEEDBACK_KINDS[kind].title}</h1>
        <Link to={`/members/feedback/${kind}/${session.sessionId}`} className={primaryButton}>Edit</Link>
      </div>
      <p className="mt-2">
        <span className="font-semibold">{session.title}</span>
        <span className="block text-sm opacity-80">{when}</span>
      </p>
      <p className="mt-2 text-sm">This is what you submitted.</p>

      {voiceNoteKey && (
        <section aria-labelledby="voice-note" className={`${card} mt-6`}>
          <h2 id="voice-note" className="font-medium">Your voice note</h2>
          <audio controls preload="metadata" src={voiceNoteUrl(voiceNoteKey)} className="mt-2 w-full max-w-md">
            Your browser can't play this recording.
          </audio>
        </section>
      )}
      {content && <ContentAnswers content={content} wording={wording} />}
      <AnswerList answers={answers} />
    </div>
  );
}
