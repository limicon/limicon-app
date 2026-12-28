import { card } from "~/components/admin-ui";
import { LinkedText } from "~/components/linked-text";
import type { Answer } from "~/lib/feedback-answers";
import type { Wording } from "~/lib/form-wording";
import { contentFileUrl, fileSize, RECORDING_ROLES, type SessionContent } from "~/lib/session-content";

/** A sent form's questions, each in a card with its answer: text, or the options chosen. */
export function AnswerList({ answers, className = "mt-6" }: { answers: Answer[]; className?: string }) {
  return (
    <dl className={`${className} grid gap-6`}>
      {answers.map(({ question, answer }, index) => (
        <div key={`${index}-${question}`} className={card}>
          <dt className="font-medium">{question}</dt>
          <dd className="mt-2 break-words whitespace-pre-wrap">
            {Array.isArray(answer) ? (
              <ul className="list-disc pl-5">
                {answer.map((line) => <li key={line}><LinkedText text={line} /></li>)}
              </ul>
            ) : answer ? (
              <LinkedText text={answer} />
            ) : (
              <span className="opacity-70">No answer</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The files and recording a host shared, each opening as members see it. `locked` is for admins
 * looking at a "Session participants only" session, whose recordings play only for the people who
 * came: it lists recording files by name only, and `locked.link` says there's a link without giving it.
 */
export function ContentAnswers({ content, wording: w, locked = null }: { content: SessionContent; wording: Wording; locked?: { link: boolean } | null }) {
  const fileList = (files: { key: string; name: string; size: number; role?: string }[], linked = true) =>
    files.length === 0 ? (
      <span className="opacity-70">No files</span>
    ) : (
      <ul className="list-disc pl-5">
        {files.map((f) => (
          <li key={f.key}>
            {linked ? <a href={contentFileUrl(f.key)} target="_blank" rel="noreferrer" className="underline">{f.name}</a> : f.name}{" "}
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
          {!content.recordingLink && !locked?.link && content.recordingFiles.length === 0 && <span className="opacity-70">No answer</span>}
          {content.recordingLink && (
            <span>
              {w.linkLabel}:{" "}
              <a href={content.recordingLink} target="_blank" rel="noreferrer" className="underline">{content.recordingLink}</a>
            </span>
          )}
          {content.recordingFiles.length > 0 && fileList(content.recordingFiles, !locked)}
          {locked?.link && <span>{w.linkLabel}: shared with its participants</span>}
          {locked && (locked.link || content.recordingFiles.length > 0) && (
            <span className="text-sm opacity-80">This session was for its participants only, so its recordings play only for the people who came.</span>
          )}
        </dd>
      </div>
    </dl>
  );
}
