import { data, Link, redirect } from "react-router";

import { card, primaryButton } from "~/components/admin-ui";
import { servicesContext } from "~/context";
import { EXPERIENCE_OPTIONS, FEEDBACK_KINDS, isFeedbackKind, TENSION_OPTIONS, type Harvest, type HostFeedback } from "~/lib/feedback";
import { relabel, type Wording } from "~/lib/form-wording";
import { getMemberForm } from "~/lib/form-wording.server";
import { getHarvest, getHostFeedback, getOwedSession } from "~/lib/feedback.server";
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
  const [{ zone }, { wording, additions }, host, harvest] = await Promise.all([
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getMemberForm(db, kind === "host" ? "host-feedback" : "harvest"),
    kind === "host" ? getHostFeedback(db, userId, sessionId) : null,
    kind === "harvest" ? getHarvest(db, userId, sessionId) : null,
  ]);
  if (!host && !harvest) throw redirect(`/members/feedback/${kind}/${sessionId}`);
  // A question admins hid since is left out, unless it was answered.
  const hidden = additions.hidden.map((key) => wording[key]);
  return { kind, wording, hidden, session, when: fullTimeRange(session.startsAt, session.endsAt, zone), host, harvest };
}

/** One question and its answer: text, or the options they chose. */
type Answer = { question: string; answer: string | string[] | null };

/** The labels of the options a host chose, and what they wrote beside Other. */
function chosen(options: readonly { key: string; label: string }[], keys: string[], other: string | null) {
  const labels = options.filter((option) => keys.includes(option.key)).map((option) => option.label);
  return other ? [...labels, `Other: ${other}`] : labels;
}

function hostAnswers(form: HostFeedback, w: Wording): Answer[] {
  const answers: Answer[] = [
    { question: w.participantCount!, answer: form.participantCount === null ? null : String(form.participantCount) },
    { question: w.experience!, answer: chosen(relabel(EXPERIENCE_OPTIONS, w, "experience"), form.experience, form.experienceOther) },
    { question: w.howItWent!, answer: form.howItWent },
    { question: w.organizerFeedback!, answer: form.organizerFeedback },
    { question: w.hadTensions!, answer: form.hadTensions ? "Yes" : "No" },
  ];
  if (!form.hadTensions) return answers;
  return [
    ...answers,
    { question: w.tensions!, answer: chosen(relabel(TENSION_OPTIONS, w, "tensions"), form.tensions, form.tensionsOther) },
    { question: w.tensionsDescription!, answer: form.tensionsDescription },
    { question: w.wantsSupport!, answer: form.wantsSupport ? w.supportYes! : w.supportNo! },
  ];
}

function harvestAnswers(form: Harvest, w: Wording): Answer[] {
  return [
    { question: w.takeaway!, answer: form.takeaway },
    { question: w.feedBack!, answer: form.feedBack },
    { question: w.attractedRepelled!, answer: form.attractedRepelled },
    { question: w.oneWord!, answer: form.oneWord },
  ];
}

export default function FeedbackView({ loaderData }: Route.ComponentProps) {
  const { kind, wording, hidden, session, when, host, harvest } = loaderData;
  const voiceNoteKey = (host ?? harvest)?.voiceNoteKey ?? null;
  const own = (host ? hostAnswers(host, wording) : harvest ? harvestAnswers(harvest, wording) : []).filter(
    ({ question, answer }) => answer !== null || !hidden.includes(question),
  );
  // Answers to added questions read as they were asked.
  const answers = [...own, ...((host ?? harvest)?.added ?? []).map(({ question, answer }) => ({ question, answer }))];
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
      <dl className="mt-6 grid gap-6">
        {answers.map(({ question, answer }, index) => (
          <div key={`${index}-${question}`} className={card}>
            <dt className="font-medium">{question}</dt>
            <dd className="mt-2 break-words whitespace-pre-wrap">
              {Array.isArray(answer) ? (
                <ul className="list-disc pl-5">
                  {answer.map((line) => <li key={line}>{line}</li>)}
                </ul>
              ) : (
                answer ?? <span className="opacity-70">No answer</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
