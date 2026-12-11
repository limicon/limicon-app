import { data, Link, redirect } from "react-router";

import { card, primaryButton } from "~/components/admin-ui";
import { servicesContext } from "~/context";
import { EXPERIENCE_OPTIONS, FEEDBACK_FORM_IDS, FEEDBACK_KINDS, isFeedbackKind, TENSION_OPTIONS, type Harvest, type HostFeedback } from "~/lib/feedback";
import { relabel, type Wording } from "~/lib/form-wording";
import { getMemberForm } from "~/lib/form-wording.server";
import { getHarvest, getHostFeedback, getOwedSession, getSessionContent } from "~/lib/feedback.server";
import { fullTimeRange } from "~/lib/format-time";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { contentFileUrl, fileSize, RECORDING_ROLES, type SessionContent } from "~/lib/session-content";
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
  const { kind, wording, hidden, session, when, host, harvest, content } = loaderData;
  const voiceNoteKey = (host ?? harvest)?.voiceNoteKey ?? null;
  const own = (host ? hostAnswers(host, wording) : harvest ? harvestAnswers(harvest, wording) : []).filter(
    ({ question, answer }) => answer !== null || !hidden.includes(question),
  );
  // Answers to added questions read as they were asked.
  const answers = [...own, ...((host ?? harvest ?? content)?.added ?? []).map(({ question, answer }) => ({ question, answer }))];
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

/** The files and recording a host shared, each opening as members see it. */
function ContentAnswers({ content, wording: w }: { content: SessionContent; wording: Wording }) {
  const fileList = (files: { key: string; name: string; size: number; role?: string }[]) =>
    files.length === 0 ? (
      <span className="opacity-70">No files</span>
    ) : (
      <ul className="list-disc pl-5">
        {files.map((f) => (
          <li key={f.key}>
            <a href={contentFileUrl(f.key)} target="_blank" rel="noreferrer" className="underline">{f.name}</a>{" "}
            <span className="text-sm opacity-80">
              {fileSize(f.size)}
              {f.role && `, ${RECORDING_ROLES.find((r) => r.value === f.role)?.label ?? ""}`}
            </span>
          </li>
        ))}
      </ul>
    );
  return (
    <dl className="mt-6 grid gap-6">
      <div className={card}>
        <dt className="font-medium">{w.files}</dt>
        <dd className="mt-2 break-words">{fileList(content.files)}</dd>
      </div>
      <div className={card}>
        <dt className="font-medium">{w.recording}</dt>
        <dd className="mt-2 grid gap-2 break-words">
          {!content.recordingLink && content.recordingFiles.length === 0 && <span className="opacity-70">No answer</span>}
          {content.recordingLink && (
            <span>
              {w.linkLabel}:{" "}
              <a href={content.recordingLink} target="_blank" rel="noreferrer" className="underline">{content.recordingLink}</a>
            </span>
          )}
          {content.recordingFiles.length > 0 && fileList(content.recordingFiles)}
        </dd>
      </div>
    </dl>
  );
}
