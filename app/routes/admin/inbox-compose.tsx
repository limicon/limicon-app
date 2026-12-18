import { useState } from "react";
import { data, Form, redirect, useNavigation } from "react-router";

import { dangerButton, FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { RecipientInput } from "~/components/recipient-input";
import { RichTextEditor } from "~/components/rich-text-editor";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/admin.server";
import { emailHtml } from "~/lib/email-html";
import { ADMIN_TOPIC, composeTopics, INBOX_LIMITS, outgoingEmail, parseCompose, startingDoc, type ComposeErrors, type ComposeInput } from "~/lib/inbox";
import { findGroupByName, listGroupPeople } from "~/lib/inbox-groups.server";
import { sendInboxEmail } from "~/lib/inbox-send.server";
import { createComposedThread, deleteDraft, getDraft, getSignature, saveComposeDraft } from "~/lib/inbox.server";
import { describeError } from "~/lib/log-error";
import { plainToRichText } from "~/lib/rich-text";
import type { Route } from "./+types/inbox-compose";

export function meta({}: Route.MetaArgs) {
  return [{ title: "Compose · Inbox · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const draftId = new URL(request.url).searchParams.get("draft");
  const draft = isUuid(draftId) ? await getDraft(db, draftId, viewer) : null;
  const [signature, privileges] = await Promise.all([draft ? null : getSignature(db, viewer), services.privileges()]);
  return {
    topics: composeTopics(privileges.has("admin")),
    draftId: draft?.id ?? null,
    start: draft
      ? { to: draft.to, subject: draft.subject, topic: draft.topic, bodyRich: draft.bodyRich ?? plainToRichText(draft.body) }
      : { to: "", subject: "", topic: "other", bodyRich: startingDoc(signature) },
    canSend: services.settings.postmarkServerToken !== null,
  };
}

type ActionData = { input: ComposeInput; errors: ComposeErrors & { send?: string } };

export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  const form = await request.formData();
  const draftId = isUuid(form.get("draftId")) ? (form.get("draftId") as string) : null;
  const intent = form.get("intent");
  const isAdmin = (await services.privileges()).has("admin");

  if (intent === "discard") {
    if (draftId) await deleteDraft(db, draftId, viewer);
    throw redirect("/admin/inbox?folder=drafts");
  }
  if (intent === "draft") {
    const parsed = parseCompose(form, false, { isAdmin, group: await findGroupByName(db, String(form.get("to") ?? "")) });
    if (!parsed.ok) return data<ActionData>({ input: parsed.input, errors: parsed.errors }, { status: 400 });
    const id = await saveComposeDraft(db, viewer, draftId, parsed.value);
    throw redirect(`/admin/inbox/compose?draft=${id}`);
  }
  if (intent === "send") {
    const group = await findGroupByName(db, String(form.get("to") ?? ""));
    const parsed = parseCompose(form, true, { isAdmin, group });
    if (!parsed.ok) return data<ActionData>({ input: parsed.input, errors: parsed.errors }, { status: 400 });
    const token = services.settings.postmarkServerToken;
    if (!token) return data<ActionData>({ input: parsed.value, errors: { send: "Sending email isn't set up yet. Save it as a draft for now." } }, { status: 503 });
    const to = group ? (await listGroupPeople(db, group.id)).map((p) => p.email) : [parsed.value.to];
    if (!to.length) return data<ActionData>({ input: parsed.value, errors: { to: "Nobody is in that group yet. Add people to it in Inbox settings → Groups." } }, { status: 400 });
    // The thread exists first, so its reply token goes in the email.
    const thread = await createComposedThread(db, viewer, { ...parsed.value, body: parsed.value.body.trimEnd() }, group);
    let refused = 0;
    try {
      ({ refused } = await sendInboxEmail(token, to, outgoingEmail({
        to: parsed.value.to,
        subject: parsed.value.subject,
        body: parsed.value.body,
        html: parsed.value.bodyRich ? emailHtml(parsed.value.bodyRich, services.settings.appUrl) : undefined,
        inboundAddress: services.settings.postmarkInboundAddress,
        token: thread.replyToken,
      })));
    } catch (error) {
      console.error({ message: "Inbox email failed", error: describeError(error) });
      // A 5xx rolls back the action's transaction (app/lib/db.server.ts), taking the thread with it.
      return data<ActionData>({ input: parsed.value, errors: { send: "It didn't send. Try again, or save it as a draft." } }, { status: 502 });
    }
    if (draftId) await deleteDraft(db, draftId, viewer);
    throw redirect(`/admin/inbox/${thread.id}?done=${refused ? "partly" : "sent"}`);
  }
  throw data("Unknown action", { status: 400 });
}

/** A new email from team@, with the admin's signature waiting under it. */
export default function ComposePage({ loaderData, actionData }: Route.ComponentProps) {
  const { draftId, start, canSend, topics } = loaderData;
  const input = actionData?.input ?? start;
  const bodyStart = "body" in input ? (input.bodyRich ?? plainToRichText(input.body)) : input.bodyRich;
  const errors = actionData?.errors ?? {};
  // A draft filed under a subject the viewer no longer has starts on Other emails.
  const [topic, setTopic] = useState(topics.some((t) => t.value === input.topic) ? input.topic : "other");
  const busy = useNavigation().state !== "idle";

  return (
    <section aria-labelledby="compose-heading" className="max-w-3xl rounded-lg border border-black/10 bg-white shadow-md dark:border-white/10 dark:bg-transparent">
      <h1 id="compose-heading" className="rounded-t-lg bg-[#F2F6FC] px-4 py-2 font-semibold text-brand-15383f">{draftId ? "Draft" : "New message"}</h1>
      <Form method="post" noValidate className="p-4">
        {draftId && <input type="hidden" name="draftId" value={draftId} />}
        <div className="grid gap-3">
          <p className="text-sm opacity-80">From Limicon &lt;team@limicon.org&gt;</p>
          <div>
            <label htmlFor="compose-to" className="text-sm font-medium">To</label>
            <RecipientInput id="compose-to" name="to" defaultValue={input.to} invalid={!!errors.to}
              describedBy={errors.to ? "compose-to-error" : "compose-to-help"} />
            {!errors.to && <p id="compose-to-help" className="mt-1 text-xs opacity-75">Type a name or address to pick a group, a member or someone on the mailing list.</p>}
            <FieldError id="compose-to-error" message={errors.to} />
          </div>
          <div>
            <label htmlFor="compose-subject" className="text-sm font-medium">Subject</label>
            <input id="compose-subject" name="subject" maxLength={INBOX_LIMITS.subject} defaultValue={input.subject} aria-invalid={!!errors.subject}
              aria-describedby={errors.subject ? "compose-subject-error" : undefined} className={`${inputClass} mt-1`} />
            <FieldError id="compose-subject-error" message={errors.subject} />
          </div>
          <div>
            <label htmlFor="compose-topic" className="text-sm font-medium">File under</label>
            <select id="compose-topic" name="topic" value={topic} onChange={(event) => setTopic(event.target.value)} aria-invalid={!!errors.topic}
              aria-describedby={errors.topic ? "compose-topic-error" : "compose-topic-help"} className={`${inputClass} mt-1`}>
              {topics.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            {!errors.topic && (
              <p id="compose-topic-help" className="mt-1 text-xs opacity-75">
                {topic === ADMIN_TOPIC
                  ? "Every admin sees this in their inbox. Other roles can't see it. Whoever you send it to still gets the email."
                  : "Replies show in the inbox of the admins who watch this subject."}
              </p>
            )}
            <FieldError id="compose-topic-error" message={errors.topic} />
          </div>
          <div>
            <RichTextEditor name="body" initial={bodyStart} label="Message" describedBy={errors.body || errors.send ? "compose-body-error" : undefined} />
            <FieldError id="compose-body-error" message={errors.body ?? errors.send} />
          </div>
        </div>
        {!canSend && <p className="mt-3 text-sm">Sending isn't set up here yet, so emails can only be saved as drafts.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="submit" name="intent" value="send" disabled={busy || !canSend} className={primaryButton}>Send</button>
          <button type="submit" name="intent" value="draft" disabled={busy} className={secondaryButton}>Save draft</button>
          <ConfirmButton name="intent" value="discard" disabled={busy} className={`${dangerButton} ml-auto`}
            message={draftId ? "Throw away this draft?" : "Throw away this email?"}>
            Discard
          </ConfirmButton>
        </div>
      </Form>
    </section>
  );
}
