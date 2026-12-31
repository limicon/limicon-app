import { useEffect, useState } from "react";
import { data, Form, Link, redirect, useLocation, useNavigation } from "react-router";

import { dangerButton, FieldError, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { LinkedText } from "~/components/linked-text";
import { RecipientInput } from "~/components/recipient-input";
import { RichText } from "~/components/rich-text";
import { RichTextEditor } from "~/components/rich-text-editor";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import { emailHtml, plainToEmailHtml, richTextToEmailHtml } from "~/lib/email-html";
import {
  forwardBody,
  forwardSubject,
  fullDate,
  outgoingEmail,
  parseForward,
  parseReply,
  quoteIntro,
  quoteMessage,
  replySubject,
  startingDoc,
  threadStatus,
  topicLabel,
} from "~/lib/inbox";
import {
  claimThread,
  deleteReplyDraft,
  deleteThread,
  getReplyDraft,
  getSignature,
  getThread,
  listForwards,
  listInboxAdmins,
  listMessages,
  markUnread,
  openThread,
  reassign,
  recordForward,
  recordReply,
  restoreThread,
  saveReplyDraft,
  setStar,
  takeBackForward,
} from "~/lib/inbox.server";
import { findGroupByName, listGroupPeople } from "~/lib/inbox-groups.server";
import { peopleCount } from "~/lib/inbox-groups";
import { sendInboxEmail } from "~/lib/inbox-send.server";
import { describeError } from "~/lib/log-error";
import { plainToRichText, type RichDoc } from "~/lib/rich-text";
import { getViewerZone } from "~/lib/viewer-zone.server";
import type { Route } from "./+types/inbox-thread";

/**
 * Opening an email takes it if nobody has, and reads it if it's the viewer's. Middleware runs
 * before every loader, so the menus' unread counts already include it.
 */
export const middleware: Route.MiddlewareFunction[] = [
  async ({ context, params, request }) => {
    const services = context.get(servicesContext);
    if (request.method === "GET" && isUuid(params.threadId)) await openThread(services.db(), params.threadId, services.viewer!.userId);
  },
];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.thread.subject ?? "Email"} · Inbox · Admin · Limicon` }];
}

export async function loader({ context, params, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  if (!isUuid(params.threadId)) throw data("No such email", { status: 404 });
  const thread = await getThread(db, params.threadId, viewer);
  if (!thread) throw data("No such email. It may have been deleted for good.", { status: 404 });
  const [messages, forwards, admins, draft, signature, { zone }, groupPeople] = await Promise.all([
    listMessages(db, thread.id),
    listForwards(db, thread.id),
    listInboxAdmins(db, thread.topic),
    getReplyDraft(db, thread.id, viewer),
    getSignature(db, viewer),
    getViewerZone(db, viewer, request.headers.get("Cookie")),
    thread.group ? listGroupPeople(db, thread.group.id) : [],
  ]);
  const { replyToken: _token, ...shown } = thread;
  return {
    viewer,
    thread: shown,
    messages: messages.map((m) => ({ ...m, when: fullDate(new Date(m.createdAt), zone) })),
    forwards: forwards.map((f) => ({ ...f, when: fullDate(new Date(f.createdAt), zone), seenWhen: f.seenAt ? fullDate(new Date(f.seenAt), zone) : null })),
    admins,
    replyStart: draft ? (draft.bodyRich ?? plainToRichText(draft.body)) : startingDoc(signature),
    hasDraft: draft !== null,
    groupPeople: groupPeople.length,
    canSend: services.settings.postmarkServerToken !== null,
    done: new URL(request.url).searchParams.get("done"),
  };
}

type ActionData = { replyError?: string; replyBody?: RichDoc | null; forwardError?: string; problem?: string };

export async function action({ context, params, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const viewer = services.viewer!.userId;
  if (!isUuid(params.threadId)) throw data("No such email", { status: 404 });
  const thread = await getThread(db, params.threadId, viewer);
  if (!thread) throw data("No such email", { status: 404 });
  const form = await request.formData();
  const here = `/admin/inbox/${thread.id}`;
  const token = services.settings.postmarkServerToken;

  switch (form.get("intent")) {
    case "reply-send": {
      const reply = parseReply(form, true);
      if (!reply.ok) return data<ActionData>({ replyError: reply.error, replyBody: reply.bodyRich }, { status: 400 });
      if (!token) return data<ActionData>({ replyError: "Sending email isn't set up yet. Save it as a draft for now.", replyBody: reply.bodyRich }, { status: 503 });
      const to = thread.group ? (await listGroupPeople(db, thread.group.id)).map((p) => p.email) : [thread.correspondentEmail];
      if (!to.length) {
        return data<ActionData>({ replyError: `Nobody is in ${thread.group!.name} now, so there's no one to send this to.`, replyBody: reply.bodyRich }, { status: 400 });
      }
      const messages = await listMessages(db, thread.id);
      const last = messages.at(-1);
      const body = last ? `${reply.body.trimEnd()}\n\n${quoteMessage(last)}` : reply.body;
      const origin = services.settings.appUrl;
      const html = reply.bodyRich
        ? emailHtml(reply.bodyRich, origin, last
          ? { intro: quoteIntro(last), html: last.bodyRich ? richTextToEmailHtml(last.bodyRich, origin) : plainToEmailHtml(last.body) }
          : undefined)
        : undefined;
      let refused = 0;
      try {
        ({ refused } = await sendInboxEmail(token, to, outgoingEmail({
          to: thread.correspondentEmail,
          subject: replySubject(thread.subject),
          body,
          html,
          inboundAddress: services.settings.postmarkInboundAddress,
          token: thread.replyToken,
        })));
      } catch (error) {
        console.error({ message: "Inbox reply failed", error: describeError(error) });
        return data<ActionData>({ replyError: "The reply didn't send. Try again, or save it as a draft.", replyBody: reply.bodyRich }, { status: 502 });
      }
      await recordReply(db, thread.id, viewer, { toEmail: thread.group?.name ?? thread.correspondentEmail, body: reply.body.trimEnd(), bodyRich: reply.bodyRich });
      throw redirect(`${here}?done=${refused ? "partly" : "sent"}`);
    }
    case "reply-draft": {
      const reply = parseReply(form, false);
      if (!reply.ok) return data<ActionData>({ replyError: reply.error, replyBody: reply.bodyRich }, { status: 400 });
      await saveReplyDraft(db, thread.id, viewer, reply);
      throw redirect(`${here}?done=draft`);
    }
    case "reply-discard": {
      await deleteReplyDraft(db, thread.id, viewer);
      throw redirect(here);
    }
    case "forward": {
      const admins = await listInboxAdmins(db, thread.topic);
      const group = await findGroupByName(db, String(form.get("toEmail") ?? ""));
      const parsed = parseForward(form, admins, group);
      if (!parsed.ok) return data<ActionData>({ forwardError: parsed.error }, { status: 400 });
      let refused = 0;
      if ("email" in parsed.to) {
        if (!token) return data<ActionData>({ forwardError: "Sending email isn't set up yet, so it can only go to an admin." }, { status: 503 });
        const to = group ? (await listGroupPeople(db, group.id)).map((p) => p.email) : [parsed.to.email];
        if (!to.length) return data<ActionData>({ forwardError: "Nobody is in that group yet. Add people to it in Inbox settings → Groups." }, { status: 400 });
        try {
          const messages = await listMessages(db, thread.id);
          ({ refused } = await sendInboxEmail(token, to, outgoingEmail({
            to: parsed.to.email,
            subject: forwardSubject(thread.subject),
            body: forwardBody(parsed.note, thread, messages),
            inboundAddress: null,
            token: thread.replyToken,
          })));
        } catch (error) {
          console.error({ message: "Inbox forward failed", error: describeError(error) });
          return data<ActionData>({ forwardError: "It didn't send. Try again." }, { status: 502 });
        }
      } else if (parsed.to.profileId === viewer) {
        return data<ActionData>({ forwardError: "Choose someone other than yourself." }, { status: 400 });
      }
      await recordForward(db, thread.id, viewer, parsed.to, parsed.note);
      throw redirect(`${here}?done=${refused ? "partly" : "forwarded"}`);
    }
    case "take-back": {
      const forwardId = form.get("forwardId");
      if (!isUuid(forwardId)) throw data("Unknown forward", { status: 400 });
      const result = await takeBackForward(db, forwardId, viewer);
      throw redirect(`${here}?done=${result === "taken-back" ? "taken-back" : "too-late"}`);
    }
    case "claim": {
      const took = await claimThread(db, thread.id, viewer);
      throw redirect(`${here}?done=${took ? "claimed" : "owned"}`);
    }
    case "reassign": {
      const to = form.get("to");
      const admins = await listInboxAdmins(db, thread.topic);
      if (typeof to !== "string" || !admins.some((a) => a.id === to)) return data<ActionData>({ problem: "Choose an admin to hand it to." }, { status: 400 });
      if (!(await reassign(db, thread.id, to, viewer))) {
        return data<ActionData>({ problem: `${thread.assignedName ?? "Someone else"} owns this email, so only they can hand it on.` }, { status: 403 });
      }
      // It's theirs now: back to the list, like Gmail after moving an email.
      throw redirect("/admin/inbox");
    }
    case "unread":
      await markUnread(db, thread.id);
      throw redirect("/admin/inbox");
    case "star":
      await setStar(db, thread.id, viewer, form.get("on") === "1");
      return data<ActionData>({});
    case "delete":
      await deleteThread(db, thread.id, viewer);
      throw redirect("/admin/inbox");
    case "restore":
      await restoreThread(db, thread.id);
      throw redirect(`${here}?done=restored`);
    default:
      throw data("Unknown action", { status: 400 });
  }
}

const doneMessages: Record<string, string> = {
  sent: "Reply sent.",
  partly: "Sent, but Postmark refused some of the group's addresses, so not everyone got it. Check the addresses in Inbox settings → Groups.",
  draft: "Draft saved. It's in Drafts too.",
  forwarded: "Forwarded. The forwarding history at the bottom shows it.",
  "taken-back": "Taken back. It's gone from their inbox.",
  "too-late": "They've already opened it, so it can't be taken back.",
  claimed: "It's yours now.",
  owned: "Someone else took it first.",
  restored: "Restored to the inbox.",
};

/** One conversation: every message in order, then Reply, Forward, Reassign or Delete. */
export default function InboxThreadPage({ loaderData, actionData }: Route.ComponentProps) {
  const { viewer, thread, messages, forwards, admins, replyStart, hasDraft, groupPeople, canSend, done } = loaderData;
  const location = useLocation();
  const busy = useNavigation().state !== "idle";
  const [panel, setPanel] = useState<"reply" | "forward" | null>(
    actionData?.replyError || hasDraft || location.hash === "#reply" ? "reply" : actionData?.forwardError ? "forward" : null,
  );
  // A finished reply, forward or draft closes its panel.
  useEffect(() => {
    if (done) setPanel(null);
  }, [done]);
  const status = threadStatus(thread);
  const deleted = thread.deletedAt !== null;
  const others = admins.filter((a) => a.id !== thread.assignedTo);
  // Nobody can take an email someone owns; its owner hands it on.
  const canReassign = thread.assignedTo === null || thread.assignedTo === viewer;

  return (
    <article>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link to="/admin/inbox" className={secondaryButton}>← Inbox</Link>
        {!deleted && (
          <>
            <button type="button" onClick={() => setPanel("reply")} className={secondaryButton}>Reply</button>
            <button type="button" onClick={() => setPanel("forward")} className={secondaryButton}>Forward</button>
            {thread.assignedTo === null && (
              <Form method="post">
                <button type="submit" name="intent" value="claim" disabled={busy} className={secondaryButton}>Assign to me</button>
              </Form>
            )}
            {canReassign && (
            <details className="relative">
              <summary className={`${secondaryButton} cursor-pointer list-none`}>Reassign</summary>
              <Form method="post" className="absolute z-20 mt-2 flex w-72 flex-col md:right-0 gap-2 rounded-lg border border-black/10 bg-white p-3 text-brand-15383f shadow-lg">
                <label htmlFor="reassign-to" className="text-sm font-medium">Hand it to</label>
                <select id="reassign-to" name="to" required className={inputClass} defaultValue="">
                  <option value="" disabled>Choose an admin</option>
                  {others.filter((a) => a.id !== viewer).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <button type="submit" name="intent" value="reassign" disabled={busy} className={primaryButton}>Reassign</button>
              </Form>
            </details>
            )}
            <Form method="post">
              <button type="submit" name="intent" value="unread" disabled={busy} className={secondaryButton}>Mark as unread</button>
            </Form>
            <Form method="post">
              <input type="hidden" name="on" value={thread.starred ? "0" : "1"} />
              <button type="submit" name="intent" value="star" disabled={busy} aria-pressed={thread.starred}
                className={`${secondaryButton} ${thread.starred ? "text-[#B07D00]" : ""}`}>
                {thread.starred ? "★ Starred" : "☆ Star"}
              </button>
            </Form>
          </>
        )}
        <Form method="post" className="ml-auto">
          {deleted ? (
            <button type="submit" name="intent" value="restore" disabled={busy} className={secondaryButton}>Restore to inbox</button>
          ) : (
            <ConfirmButton name="intent" value="delete" disabled={busy} className={dangerButton}
              message="Delete this email? It goes to Deleted, where it can be restored for 30 days.">
              Delete
            </ConfirmButton>
          )}
        </Form>
      </div>

      {done && doneMessages[done] && <Notice tone={done === "too-late" || done === "owned" || done === "partly" ? "problem" : "ok"}>{doneMessages[done]}</Notice>}
      {actionData?.problem && <Notice tone="problem">{actionData.problem}</Notice>}

      <header className="mb-4">
        <h1 className="text-2xl font-semibold">{thread.subject}</h1>
        <p className="mt-1 text-sm opacity-80">{topicLabel(thread.topic)}</p>
      </header>

      <StatusBanner status={status} deleted={deleted} readBy={thread.readByName} repliedBy={thread.repliedByName} owner={thread.assignedName} mine={thread.assignedTo === viewer} />

      <ol className="mt-4 space-y-3">
        {messages.map((m) => (
          <li key={m.id} className={`rounded-lg border p-4 ${m.direction === "out" ? "border-[#CDEBE3] bg-[#F3FAF7] dark:border-white/10 dark:bg-white/5" : "border-black/10 bg-white dark:border-white/10 dark:bg-transparent"}`}>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-semibold">{m.direction === "out" ? "Limicon" : m.fromName ?? m.fromEmail}</span>
              <span className="text-sm opacity-75">&lt;{m.fromEmail}&gt;</span>
              <span className="ml-auto text-sm opacity-75">{m.when}</span>
              <span className="w-full text-sm opacity-75">
                to {m.toEmail}
                {m.direction === "out" && <> · {m.sentByName ? `sent by ${m.sentByName}` : "sent from Gmail"}</>}
              </span>
            </div>
            {m.bodyRich ? <RichText doc={m.bodyRich} compact className="break-words" /> : <div className="break-words whitespace-pre-wrap"><LinkedText text={m.body} /></div>}
          </li>
        ))}
      </ol>

      {!deleted && panel === "reply" && (
        <section id="reply" aria-labelledby="reply-heading" className="mt-4 rounded-lg border border-black/10 bg-white p-4 shadow-md dark:border-white/10 dark:bg-transparent">
          <h2 id="reply-heading" className="mb-2 font-semibold">Reply to {thread.group?.name ?? thread.correspondentName ?? thread.correspondentEmail}{" "}
            <span className="font-normal opacity-75">{thread.group ? `(group, ${peopleCount(groupPeople)})` : <>&lt;{thread.correspondentEmail}&gt;</>}</span>
          </h2>
          {thread.group && (
            <p className="mb-2 text-sm">
              {thread.group.deleted
                ? "This group has been deleted, so a reply has nobody to go to. Use Forward to send the conversation to someone."
                : "Everyone in the group gets your reply, each as their own email."}
            </p>
          )}
          {!canSend && <p className="mb-2 text-sm">Sending isn't set up here yet, so replies can only be saved as drafts.</p>}
          <Form method="post">
            <RichTextEditor name="body" initial={actionData?.replyBody ?? replyStart} label="Your reply" autoFocus="start"
              describedBy={actionData?.replyError ? "reply-error reply-help" : "reply-help"} />
            <FieldError id="reply-error" message={actionData?.replyError} />
            <p id="reply-help" className="mt-1 text-xs opacity-75">The message you're answering is quoted under your reply. Change your signature in your <Link to="/admin/settings#signature" className="underline">Settings</Link>.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="submit" name="intent" value="reply-send" disabled={busy || !canSend} className={primaryButton}>Send</button>
              <button type="submit" name="intent" value="reply-draft" disabled={busy} className={secondaryButton}>Save draft</button>
              {hasDraft ? (
                <ConfirmButton name="intent" value="reply-discard" disabled={busy} className={dangerButton} message="Throw away this draft?">Discard draft</ConfirmButton>
              ) : (
                <button type="button" onClick={() => setPanel(null)} className={dangerButton}>Cancel</button>
              )}
            </div>
          </Form>
        </section>
      )}

      {!deleted && panel === "forward" && (
        <section aria-labelledby="forward-heading" className="mt-4 rounded-lg border border-black/10 bg-white p-4 shadow-md dark:border-white/10 dark:bg-transparent">
          <h2 id="forward-heading" className="mb-1 font-semibold">Forward</h2>
          <p className="mb-3 text-sm">
            To another admin, it shows in their inbox, and you can take it back until they open it. To an email address or a group, it sends the whole conversation, and can't be taken back.
          </p>
          <Form method="post" className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="forward-admin" className="text-sm font-medium">An admin</label>
              <select id="forward-admin" name="toAdmin" defaultValue="" className={`${inputClass} mt-1`}>
                <option value="">None</option>
                {admins.filter((a) => a.id !== viewer).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="forward-email" className="text-sm font-medium">Or an email address or group</label>
              <RecipientInput id="forward-email" name="toEmail" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="forward-note" className="text-sm font-medium">Note <span className="font-normal opacity-70">(optional)</span></label>
              <textarea id="forward-note" name="note" rows={3} className={`${inputClass} mt-1`} />
            </div>
            <FieldError id="forward-error" message={actionData?.forwardError} />
            <div className="flex gap-2 sm:col-span-2">
              <button type="submit" name="intent" value="forward" disabled={busy} className={primaryButton}>Forward</button>
              <button type="button" onClick={() => setPanel(null)} className={dangerButton}>Cancel</button>
            </div>
          </Form>
        </section>
      )}

      <details className="mt-8 rounded-lg border border-black/10 dark:border-white/10">
        <summary className="cursor-pointer px-4 py-2 text-sm font-semibold">Forwarding history ({forwards.length})</summary>
        {forwards.length === 0 ? (
          <p className="px-4 pb-3 text-sm">Nobody has forwarded this email.</p>
        ) : (
          <ul className="divide-y divide-black/10 px-4 pb-2 text-sm dark:divide-white/10">
            {forwards.map((f) => (
              <li key={f.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                <span>
                  <b>{f.forwardedByName ?? "Someone"}</b> forwarded it to <b>{f.toName ?? f.toEmail}</b> · {f.when}
                </span>
                <span className="opacity-80">
                  {f.takenBackAt ? "Taken back" : f.toEmail ? "Emailed" : f.seenAt ? `Opened ${f.seenWhen}` : "Not opened yet"}
                </span>
                {f.note && <span className="w-full opacity-80">"<LinkedText text={f.note} />"</span>}
                {f.forwardedBy === viewer && f.toProfile && !f.seenAt && !f.takenBackAt && (
                  <Form method="post" className="ml-auto">
                    <input type="hidden" name="forwardId" value={f.id} />
                    <button type="submit" name="intent" value="take-back" disabled={busy} className="font-semibold underline">Undo: take it back</button>
                  </Form>
                )}
              </li>
            ))}
          </ul>
        )}
      </details>
    </article>
  );
}

function StatusBanner({ status, deleted, readBy, repliedBy, owner, mine }: {
  status: "unread" | "read" | "replied";
  deleted: boolean;
  readBy: string | null;
  repliedBy: string | null;
  owner: string | null;
  mine: boolean;
}) {
  const look = {
    unread: "border-[#F2C94C] bg-[#FFF6D6] text-[#5A3612]",
    read: "border-brand-c9dadc bg-brand-e2e8e9/60 text-brand-15383f",
    replied: "border-[#9BD3C2] bg-[#E3F4EE] text-[#0F4A3C]",
  }[status];
  const text = {
    unread: owner ? `Needs attention: ${mine ? "you haven't" : `${owner} hasn't`} opened the latest message yet.` : "Needs attention: nobody owns it yet. Replying, or Assign to me, makes it yours.",
    read: `Read by ${readBy ?? "the team"}, not replied to yet.`,
    replied: repliedBy ? `Replied by ${repliedBy}.` : "Replied from Gmail.",
  }[status];
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border px-4 py-2 ${look}`}>
      <span className="font-semibold">{deleted ? "Deleted. " : ""}{text}</span>
      <span>Assigned to <b>{owner ? (mine ? `${owner} (you)` : owner) : "nobody yet"}</b></span>
    </div>
  );
}
