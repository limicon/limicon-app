import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { primaryButton, secondaryButton } from "~/components/admin-ui";
import { HarvestQuestions, HostQuestions, required } from "~/components/feedback-questions";
import { ContentQuestions } from "~/components/session-content-questions";
import { servicesContext } from "~/context";
import { refusedFields } from "~/lib/analytics";
import { FEEDBACK_FORM_IDS, FEEDBACK_KINDS, isFeedbackKind, parseHarvest, parseHostDraft, parseHostFeedback } from "~/lib/feedback";
import { hasRequired, readAddedAnswers, storedAnswers } from "~/lib/form-builder";
import { anyRequired, missingAnswers } from "~/lib/form-required";
import { getShownForm } from "~/lib/form-wording.server";
import {
  getDraft,
  getHarvest,
  getHostFeedback,
  getOwedSession,
  getSessionContent,
  saveDraft,
  saveHarvest,
  saveHostFeedback,
  saveSessionContent,
} from "~/lib/feedback.server";
import { contentKeys, parseSessionContent, type SessionContent } from "~/lib/session-content";
import { fullTimeRange } from "~/lib/format-time";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/feedback-form";

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData ? FEEDBACK_KINDS[loaderData.kind].title : "Feedback"} · Members · Limicon` }];
}

export async function loader({ request, params, context }: Route.LoaderArgs) {
  if (!isFeedbackKind(params.kind)) throw data("Not found", { status: 404 });
  const kind = params.kind;
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  const db = services.db();
  const userId = services.viewer!.userId;
  const session = edition ? await getOwedSession(db, kind, userId, edition.id, params.sessionId) : null;
  if (!session) throw data("Not found", { status: 404 });
  const id = session.sessionId;
  const [{ zone }, { wording, additions }, host, harvest, content] = await Promise.all([
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getShownForm(db, FEEDBACK_FORM_IDS[kind]),
    kind === "host" ? getHostFeedback(db, userId, id) : null,
    kind === "harvest" ? getHarvest(db, userId, id) : null,
    kind === "content" ? getSessionContent(db, userId, id) : null,
  ]);
  const submitted = Boolean(host ?? harvest ?? content);
  const [hostDraft, harvestDraft, contentDraft] = await Promise.all([
    kind === "host" && !submitted ? getDraft(db, "host", userId, id) : null,
    kind === "harvest" && !submitted ? getDraft(db, "harvest", userId, id) : null,
    kind === "content" && !submitted ? getDraft(db, "content", userId, id) : null,
  ]);
  const withAdded = <T extends { added?: unknown }>(answers: T | null) => (answers ? { ...answers, added: storedAnswers(answers.added) } : null);
  return {
    kind,
    wording,
    additions,
    session,
    when: fullTimeRange(session.startsAt, session.endsAt, zone),
    submitted,
    draft: Boolean(hostDraft ?? harvestDraft ?? contentDraft),
    host: withAdded(host ?? hostDraft),
    harvest: withAdded(harvest ?? harvestDraft),
    content: withAdded(content ?? contentDraft),
  };
}

/**
 * Submits the member's own answers, or saves them as a draft (`intent=draft`), for a session they
 * may fill this form in for, and nobody else's.
 */
export async function action({ request, params, context }: Route.ActionArgs) {
  if (!isFeedbackKind(params.kind)) throw data("Not found", { status: 404 });
  const { kind, sessionId } = params;
  const services = context.get(servicesContext);
  const { edition } = await services.membership();
  if (!edition) throw data("Not found", { status: 404 });
  const db = services.db();
  const userId = services.viewer!.userId;
  if (!(await getOwedSession(db, kind, userId, edition.id, sessionId))) throw data("Not found", { status: 404 });
  const form = await request.formData();
  const asDraft = form.get("intent") === "draft";
  const formId = FEEDBACK_FORM_IDS[kind];
  const { additions } = await getShownForm(db, formId);
  const added = readAddedAnswers(formId, additions, form, { draft: asDraft });
  /** Built-in questions admins made required, checked only to submit. */
  const missing = (answered: Record<string, boolean | undefined>) => (asDraft ? {} : missingAnswers(formId, additions, answered));

  const fail = (errors: Record<string, string>) => {
    services.track("form_rejected", { form: kind, fields: refusedFields(errors, added.errors) });
    return { errors };
  };
  /** A new voice note must be one this member uploaded. */
  const checkVoiceNote = async (key: string | null) => {
    if (!key) return null;
    const earlier =
      kind === "host"
        ? ((await getHostFeedback(db, userId, sessionId)) ?? (await getDraft(db, "host", userId, sessionId)))
        : ((await getHarvest(db, userId, sessionId)) ?? (await getDraft(db, "harvest", userId, sessionId)));
    if (key === earlier?.voiceNoteKey) return null;
    const object = await services.media.head(key);
    return object?.customMetadata?.uploadedBy === userId ? null : fail({ voiceNote: "That voice note didn't upload. Record it again." });
  };

  /**
   * New files must be ones this member uploaded, and their sizes are what storage holds. Files
   * already on their form or draft stay as they are.
   */
  const checkFiles = async (answers: SessionContent) => {
    const earlier = new Set(contentKeys((await getSessionContent(db, userId, sessionId)) ?? (await getDraft(db, "content", userId, sessionId))));
    const sizes = new Map<string, number>();
    for (const key of contentKeys(answers)) {
      if (earlier.has(key)) continue;
      const object = await services.media.head(key);
      if (object?.customMetadata?.uploadedBy !== userId) return null;
      sizes.set(key, object.size);
    }
    const sized = <T extends { key: string; size: number }>(f: T) => ({ ...f, size: sizes.get(f.key) ?? f.size });
    return { ...answers, files: answers.files.map(sized), recordingFiles: answers.recordingFiles.map(sized) };
  };

  // A replaced or removed recording stays in storage for admins: the archive keeps its key.
  let outcome: "saved" | "submitted" | "not-found";
  if (kind === "content") {
    const parsed = parseSessionContent(form);
    if (!parsed.ok || Object.keys(added.errors).length) return fail({ ...(parsed.ok ? {} : parsed.errors), ...added.errors });
    const checked = await checkFiles(parsed.value);
    if (!checked) return fail({ files: "A file didn't finish uploading. Remove it and add it again." });
    const answers = { ...checked, added: added.answers };
    outcome = asDraft
      ? await saveDraft(db, "content", userId, edition.id, sessionId, answers)
      : (await saveSessionContent(db, userId, edition.id, sessionId, answers)) ? "saved" : "not-found";
  } else if (kind === "host") {
    if (asDraft) {
      const parsed = parseHostDraft(form);
      if (!parsed.ok || Object.keys(added.errors).length) return fail({ ...(parsed.ok ? {} : parsed.errors), ...added.errors });
      const refused = await checkVoiceNote(parsed.value.voiceNoteKey);
      if (refused) return refused;
      outcome = await saveDraft(db, "host", userId, edition.id, sessionId, { ...parsed.value, added: added.answers });
    } else {
      const parsed = parseHostFeedback(form);
      const v = parsed.ok ? parsed.value : null;
      const unanswered = v
        ? missing({
            voiceNote: Boolean(v.voiceNoteKey),
            participantCount: v.participantCount !== null,
            howItWent: Boolean(v.howItWent),
            organizerFeedback: Boolean(v.organizerFeedback),
            tensionsDescription: v.hadTensions ? Boolean(v.tensionsDescription) : undefined,
          })
        : {};
      if (!parsed.ok || Object.keys(added.errors).length || Object.keys(unanswered).length) {
        return fail({ ...(parsed.ok ? {} : parsed.errors), ...unanswered, ...added.errors });
      }
      const refused = await checkVoiceNote(parsed.value.voiceNoteKey);
      if (refused) return refused;
      outcome = (await saveHostFeedback(db, userId, edition.id, sessionId, { ...parsed.value, added: added.answers })) ? "saved" : "not-found";
    }
  } else {
    const parsed = parseHarvest(form);
    const v = parsed.ok ? parsed.value : null;
    const unanswered = v
      ? missing({
          voiceNote: Boolean(v.voiceNoteKey),
          takeaway: Boolean(v.takeaway),
          feedBack: Boolean(v.feedBack),
          attractedRepelled: Boolean(v.attractedRepelled),
          oneWord: Boolean(v.oneWord),
        })
      : {};
    if (!parsed.ok || Object.keys(added.errors).length || Object.keys(unanswered).length) {
      return fail({ ...(parsed.ok ? {} : parsed.errors), ...unanswered, ...added.errors });
    }
    const refused = await checkVoiceNote(parsed.value.voiceNoteKey);
    if (refused) return refused;
    const answers = { ...parsed.value, added: added.answers };
    outcome = asDraft
      ? await saveDraft(db, "harvest", userId, edition.id, sessionId, answers)
      : (await saveHarvest(db, userId, edition.id, sessionId, answers)) ? "saved" : "not-found";
  }
  if (outcome === "not-found") throw data("Not found", { status: 404 });
  if (outcome === "submitted") {
    return fail({ form: "You've already submitted this form, so it can't go back to a draft. Use Save changes to update what you submitted." });
  }
  throw redirect(`/members/feedback/${kind}?${asDraft ? "draft" : "sent"}=1`);
}

export default function FeedbackFormPage({ loaderData, actionData }: Route.ComponentProps) {
  const { kind, wording, additions, session, when, submitted, draft, host, harvest, content } = loaderData;
  const errors: Record<string, string> = actionData?.errors ?? {};
  const [recording, setRecording] = useState(false);
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const savingDraft = busy && navigation.formData?.get("intent") === "draft";
  return (
    <div>
      <p className="text-sm">
        <Link to={`/members/feedback/${kind}`} className="underline">← {FEEDBACK_KINDS[kind].title}</Link>
      </p>
      <h1 className="mt-2 text-3xl font-semibold">{FEEDBACK_KINDS[kind].title}</h1>
      <p className="mt-2">
        <span className="font-semibold">{session.title}</span>
        <span className="block text-sm opacity-80">{when}</span>
      </p>
      {submitted && <p className="mt-2 text-sm">You submitted this form. Change any answer, then save your changes.</p>}
      {draft && <p className="mt-2 text-sm">This is your saved draft. It isn't submitted yet.</p>}
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="mt-4 font-semibold text-[#B3261E] dark:text-[#F2B8B5]">
          {errors.form ?? "Some answers need a look. They're marked below."}
        </p>
      )}
      <p className="mt-4 text-sm">
        {kind === "host" || hasRequired(additions) || anyRequired(FEEDBACK_FORM_IDS[kind], additions) ? <>{required} marks a question that needs an answer before you submit.</> : "Every question is optional."}
      </p>
      <Form method="post" className="mt-6 grid gap-6" noValidate>
        {kind === "content" ? (
          <ContentQuestions
            wording={wording}
            additions={additions}
            saved={content}
            errors={errors}
            onBusy={setRecording}
            participantsOnly={session.privacy === "participants"}
          />
        ) : kind === "host" ? (
          <HostQuestions wording={wording} additions={additions} saved={host} errors={errors} onBusy={setRecording} />
        ) : (
          <HarvestQuestions wording={wording} additions={additions} saved={harvest} errors={errors} onBusy={setRecording} />
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" name="intent" value="submit" disabled={busy || recording} className={primaryButton}>
            {submitted ? (busy ? "Saving…" : "Save changes") : busy && !savingDraft ? "Submitting…" : "Submit"}
          </button>
          {!submitted && (
            <button type="submit" name="intent" value="draft" disabled={busy || recording} className={`${secondaryButton} py-2 disabled:opacity-50`}>
              {savingDraft ? "Saving…" : "Save as draft"}
            </button>
          )}
          {recording && <span className="text-sm">{kind === "content" ? "Wait for your file to finish uploading." : "Finish your voice note first."}</span>}
        </div>
      </Form>
    </div>
  );
}
