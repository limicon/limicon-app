import { data, Link } from "react-router";

import { card, formatWhen, PageHeading } from "~/components/admin-ui";
import { AnswerList, ContentAnswers } from "~/components/feedback-answers";
import { servicesContext } from "~/context";
import { FEEDBACK_FORM_IDS, FEEDBACK_KINDS, isFeedbackKind } from "~/lib/feedback";
import { formAnswers } from "~/lib/feedback-answers";
import { listSubmissions } from "~/lib/feedback.server";
import { getMemberForm } from "~/lib/form-wording.server";
import { fullTimeRange } from "~/lib/format-time";
import { getViewerZone } from "~/lib/viewer-zone.server";
import { voiceNoteUrl } from "~/lib/voice-notes";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/form-submissions-kind";

/** Needs the `admin` privilege: these say how sessions and the people in them went. */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData ? FEEDBACK_KINDS[loaderData.kind].title : "Submissions"} · Admin · Limicon` }];
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  if (!isFeedbackKind(params.kind)) throw data("Not found", { status: 404 });
  const kind = params.kind;
  const services = context.get(servicesContext);
  const db = services.db();
  const userId = services.viewer!.userId;
  const [{ edition }, { zone }, { wording, additions }] = await Promise.all([
    services.membership(),
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getMemberForm(db, FEEDBACK_FORM_IDS[kind]),
  ]);
  const submissions = edition ? await listSubmissions(db, kind, edition.id) : [];
  const hidden = additions.hidden.map((key) => wording[key]!);
  return {
    kind,
    wording,
    submissions: submissions.map((s) => ({
      key: `${s.sessionId}-${s.email ?? s.submittedAt.toString()}`,
      title: s.title,
      when: fullTimeRange(s.startsAt, s.endsAt, zone),
      name: s.name,
      email: s.email,
      submittedAt: s.submittedAt,
      voiceNoteKey: (s.host ?? s.harvest)?.voiceNoteKey ?? null,
      // The page is never sent what opens a participants-only recording: its link or its files' keys.
      content: s.content && s.privacy === "participants"
        ? { ...s.content, recordingLink: null, recordingFiles: s.content.recordingFiles.map((file, i) => ({ ...file, key: String(i) })) }
        : s.content,
      locked: s.privacy === "participants" ? { link: Boolean(s.content?.recordingLink) } : null,
      answers: formAnswers({ host: s.host, harvest: s.harvest, added: (s.host ?? s.harvest ?? s.content)?.added }, wording, hidden),
    })),
  };
}

/** Every Session Host Feedback, Session Participant Feedback or session content sent this edition, newest first (FRM-5). */
export default function FormSubmissionsKind({ loaderData }: Route.ComponentProps) {
  const { kind, wording, submissions } = loaderData;
  return (
    <>
      <p>
        <Link to="/admin/forms/submissions" className="underline">Back to Submissions</Link>
      </p>
      <div className="mt-4">
        <PageHeading title={FEEDBACK_KINDS[kind].title}>
          <p>
            {submissions.length === 0
              ? "Nobody has sent this form yet."
              : `${submissions.length} ${submissions.length === 1 ? "submission" : "submissions"} this edition, newest first.`}
          </p>
        </PageHeading>
      </div>
      <ul className="grid gap-8">
        {submissions.map((s) => (
          <li key={s.key} className="grid gap-1">
            <h2 className="text-lg font-semibold break-words">{s.title}</h2>
            <p className="text-sm opacity-80">{s.when}</p>
            <p className="text-sm">
              <span className="font-semibold">{s.name ?? s.email ?? "A member who has left"}</span>
              {s.name && s.email && <span className="opacity-80"> · {s.email}</span>}
              <span className="opacity-80"> · sent {formatWhen(s.submittedAt, { dateStyle: "medium", timeStyle: "short" })}</span>
            </p>
            {s.voiceNoteKey && (
              <div className={`${card} mt-3`}>
                <p className="font-medium">Voice note</p>
                <audio controls preload="none" src={voiceNoteUrl(s.voiceNoteKey)} className="mt-2 w-full max-w-md">
                  Your browser can't play this recording.
                </audio>
              </div>
            )}
            {s.content && <ContentAnswers content={s.content} wording={wording} locked={s.locked} />}
            {s.answers.length > 0 && <AnswerList answers={s.answers} className="mt-3" />}
          </li>
        ))}
      </ul>
    </>
  );
}
