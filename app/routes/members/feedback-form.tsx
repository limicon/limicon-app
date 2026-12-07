import { useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { primaryButton, secondaryButton } from "~/components/admin-ui";
import { HarvestQuestions, HostQuestions, required } from "~/components/feedback-questions";
import { servicesContext } from "~/context";
import { FEEDBACK_KINDS, isFeedbackKind, parseHarvest, parseHostDraft, parseHostFeedback } from "~/lib/feedback";
import { hasRequired, readAddedAnswers, storedAnswers } from "~/lib/form-builder";
import { getMemberForm } from "~/lib/form-wording.server";
import { getDraft, getHarvest, getHostFeedback, getOwedSession, saveDraft, saveHarvest, saveHostFeedback } from "~/lib/feedback.server";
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
  const [{ zone }, { wording, additions }, host, harvest] = await Promise.all([
    getViewerZone(db, userId, request.headers.get("Cookie")),
    getMemberForm(db, kind === "host" ? "host-feedback" : "harvest"),
    kind === "host" ? getHostFeedback(db, userId, id) : null,
    kind === "harvest" ? getHarvest(db, userId, id) : null,
  ]);
  const submitted = Boolean(host ?? harvest);
  const [hostDraft, harvestDraft] = await Promise.all([
    kind === "host" && !submitted ? getDraft(db, "host", userId, id) : null,
    kind === "harvest" && !submitted ? getDraft(db, "harvest", userId, id) : null,
  ]);
  const withAdded = <T extends { added?: unknown }>(answers: T | null) => (answers ? { ...answers, added: storedAnswers(answers.added) } : null);
  return {
    kind,
    wording,
    additions,
    session,
    when: fullTimeRange(session.startsAt, session.endsAt, zone),
    submitted,
    draft: Boolean(hostDraft ?? harvestDraft),
    host: withAdded(host ?? hostDraft),
    harvest: withAdded(harvest ?? harvestDraft),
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
  const formId = kind === "host" ? "host-feedback" : "harvest";
  const added = readAddedAnswers(formId, (await getMemberForm(db, formId)).additions, form, { draft: asDraft });

  const fail = (errors: Record<string, string>) => ({ errors });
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

  // A replaced or removed recording stays in storage for admins: the archive keeps its key.
  let outcome: "saved" | "submitted" | "not-found";
  if (kind === "host") {
    if (asDraft) {
      const parsed = parseHostDraft(form);
      if (!parsed.ok || Object.keys(added.errors).length) return fail({ ...(parsed.ok ? {} : parsed.errors), ...added.errors });
      const refused = await checkVoiceNote(parsed.value.voiceNoteKey);
      if (refused) return refused;
      outcome = await saveDraft(db, "host", userId, edition.id, sessionId, { ...parsed.value, added: added.answers });
    } else {
      const parsed = parseHostFeedback(form);
      if (!parsed.ok || Object.keys(added.errors).length) return fail({ ...(parsed.ok ? {} : parsed.errors), ...added.errors });
      const refused = await checkVoiceNote(parsed.value.voiceNoteKey);
      if (refused) return refused;
      outcome = (await saveHostFeedback(db, userId, edition.id, sessionId, { ...parsed.value, added: added.answers })) ? "saved" : "not-found";
    }
  } else {
    const parsed = parseHarvest(form);
    if (!parsed.ok || Object.keys(added.errors).length) return fail({ ...(parsed.ok ? {} : parsed.errors), ...added.errors });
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
  const { kind, wording, additions, session, when, submitted, draft, host, harvest } = loaderData;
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
        {kind === "host" || hasRequired(additions) ? <>{required} marks a question that needs an answer before you submit.</> : "Every question is optional."}
      </p>
      <Form method="post" className="mt-6 grid gap-6" noValidate>
        {kind === "host" ? (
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
          {recording && <span className="text-sm">Finish your voice note first.</span>}
        </div>
      </Form>
    </div>
  );
}
