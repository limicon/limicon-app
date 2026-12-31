import { useEffect, useId, useRef, useState } from "react";
import { data, Form, Link, redirect, useFetcher, useNavigation } from "react-router";

import { card, dangerButton, FieldError, formatWhen, inputClass, Notice, primaryButton, secondaryButton } from "~/components/admin-ui";
import { EmailPreview } from "~/components/email-preview";
import { EmailTabs } from "~/components/email-tabs";
import { RichTextEditor } from "~/components/rich-text-editor";
import { Problem, SaveTemplate, TemplateDialog, YesNo } from "~/components/template-dialogs";
import { servicesContext } from "~/context";
import { isUuid } from "~/lib/uuid";
import {
  AUDIENCES,
  audienceLabel,
  becauseLine,
  CAMPAIGN_FIELDS,
  campaignContent,
  campaignMessage,
  checkCampaign,
  rate,
  SUBJECT_MAX,
  type Audience,
} from "~/lib/campaigns";
import { audienceCounts, audienceRecipients, listCampaigns, listCampaignTemplates, sendCampaign, unsubscribeCounts } from "~/lib/campaigns.server";
import { CAMPAIGN_STREAM } from "~/lib/email-tracking";
import { unknownFields } from "~/lib/email-fields";
import { describeError } from "~/lib/log-error";
import { sendBatch } from "~/lib/postmark.server";
import { readRichText, richTextToPlain, type RichDoc } from "~/lib/rich-text";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/campaigns";
import type { CampaignTemplateOutcome } from "./campaign-templates";

/** Admins, and roles that send email from team@ (app/lib/admin-roles.ts). */
export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({}: Route.MetaArgs) {
  return [{ title: "Campaigns · Emails · Admin · Limicon" }];
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const [{ edition }, privileges] = await Promise.all([services.membership(), services.privileges()]);
  const userId = services.viewer!.userId;
  const isAdmin = privileges.has("admin");
  const [counts, templates, campaigns, unsubscribed, [me]] = await Promise.all([
    audienceCounts(db, edition?.id ?? null),
    listCampaignTemplates(db, { userId, isAdmin }),
    listCampaigns(db),
    unsubscribeCounts(db),
    db<{ firstName: string | null }[]>`select first_name as "firstName" from public.profiles where id = ${userId}`,
  ]);
  const year = edition?.year ?? null;
  const params = new URL(request.url).searchParams;
  return {
    privileges: [...privileges],
    audiences: AUDIENCES.map((a) => ({ key: a.key, label: audienceLabel(a.key, year), count: counts[a.key], because: becauseLine(a.key, year) })),
    templates,
    canDeleteTemplates: isAdmin,
    campaigns,
    unsubscribed,
    // A fresh id per page, so posting the same page twice sends the campaign once.
    newId: crypto.randomUUID(),
    firstName: me?.firstName ?? null,
    origin: services.settings.appUrl,
    canSend: services.settings.postmarkServerToken !== null,
    tracking: services.settings.postmarkWebhookSecret !== null,
    sent: params.get("sent"),
  };
}

type ActionData = { errors: { audience?: string; subject?: string; body?: string; send?: string }; tested?: string };

/** Sends the campaign to its group, or a test of it to the viewer alone. */
export async function action({ context, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const db = services.db();
  const form = await request.formData();
  const intent = form.get("intent");
  // Emailing a whole group takes a post that says so.
  if (intent !== "send" && intent !== "test") throw data("Unknown action", { status: 400 });
  const checked = checkCampaign(form);
  if (!checked.ok) return data<ActionData>({ errors: checked.errors }, { status: 400 });
  const token = services.settings.postmarkServerToken;
  if (!token) return data<ActionData>({ errors: { send: "Email isn't set up here: Postmark's server token is missing, so nothing was sent." } }, { status: 503 });
  const { edition } = await services.membership();
  const year = edition?.year ?? null;
  const { audience, subject, body } = checked.value;
  const because = becauseLine(audience, year);
  const origin = services.settings.appUrl;

  if (intent === "test") {
    const email = services.viewer!.email;
    if (!email) return data<ActionData>({ errors: { send: "Your account has no email address to send a test to." } }, { status: 400 });
    const [me] = await db<{ firstName: string | null }[]>`select first_name as "firstName" from public.profiles where id = ${services.viewer!.userId}`;
    try {
      const message = campaignMessage({ campaignId: "test", subject: `[Test] ${subject}`, body, because, origin }, { email, profileId: null, firstName: me?.firstName ?? null });
      const [result] = await sendBatch(token, CAMPAIGN_STREAM, [message], { track: false });
      if (result?.ErrorCode !== 0) return data<ActionData>({ errors: { send: `Postmark didn't send the test: ${result?.Message ?? "no answer"}` } }, { status: 502 });
    } catch (error) {
      console.error("Campaign test failed", describeError(error));
      return data<ActionData>({ errors: { send: "The test couldn't be sent. Try again in a minute." } }, { status: 502 });
    }
    return data<ActionData>({ errors: {}, tested: email });
  }

  const id = form.get("campaignId");
  if (!isUuid(id)) throw data("Missing campaign id", { status: 400 });
  const recipients = await audienceRecipients(db, audience, edition?.id ?? null);
  if (recipients.length === 0) return data<ActionData>({ errors: { audience: "Nobody is in that group, so there's no one to send to." } }, { status: 400 });
  const templateId = isUuid(form.get("template")) ? (form.get("template") as string) : null;
  const result = await sendCampaign(db, token, {
    id,
    audience,
    audienceLabel: audienceLabel(audience, year),
    because,
    templateId,
    subject,
    body,
    sentBy: services.viewer!.userId,
    origin,
  }, recipients);
  if (result && result.sent === 0) {
    // Nothing went out, so there's no campaign to keep, and the same page can try again.
    await db`delete from public.email_campaigns where id = ${id}`;
    return data<ActionData>({ errors: { send: "Postmark didn't accept any of the emails, so nothing was sent. Try again in a minute." } }, { status: 502 });
  }
  throw redirect(`/admin/campaigns?sent=${id}#sent`);
}

/** Emails → Campaigns: write one email to a group of people, preview it, and send it; then see how it did. */
export default function Campaigns({ loaderData, actionData }: Route.ComponentProps) {
  const { campaigns, sent, tracking, unsubscribed } = loaderData;
  const justSent = sent ? campaigns.find((c) => c.id === sent) : null;
  return (
    <>
      <EmailTabs privileges={loaderData.privileges} />
      {justSent && (
        <Notice>
          Sent “{justSent.subject}” to {justSent.stats.sent} {justSent.stats.sent === 1 ? "person" : "people"}
          {justSent.stats.failed > 0 && `. Postmark refused ${justSent.stats.failed}`}.
        </Notice>
      )}
      <section aria-labelledby="new-campaign" className={card}>
        <h2 id="new-campaign" className="text-xl font-semibold">New campaign</h2>
        <p className="mt-1 max-w-[68ch] text-sm opacity-80">
          One email to a group of people, such as the newsletter, from team@limicon.org. Each one ends with a note saying why
          the person is getting it and an Unsubscribe button. Anyone who unsubscribes gets no more campaigns; automated emails,
          such as ticket confirmations, still reach them.
        </p>
        {!loaderData.canSend && (
          <p className="mt-3 text-sm font-medium">Email isn't set up here (no Postmark server token), so Send and Send me a test will say so.</p>
        )}
        {/* A fresh form, and campaign id, after each send. */}
        <CampaignForm key={sent ?? "new"} {...loaderData} actionData={actionData} />
      </section>

      <section aria-labelledby="sent" className="mt-10">
        <h2 id="sent" className="text-xl font-semibold">Sent campaigns</h2>
        <p className="mt-1 max-w-[68ch] text-sm opacity-80">
          {tracking
            ? "Opens, clicks, bounces and unsubscribes come in from Postmark as they happen. Rates are out of the emails sent. Apple Mail opens every email to load it, so open rates run high."
            : "Opens, clicks and unsubscribes will show here once Postmark's tracking webhook is set up (docs/config-postmark.md → Tracking)."}{" "}
          Campaigns leave out {unsubscribed.unsubscribe} unsubscribed {unsubscribed.unsubscribe === 1 ? "address" : "addresses"}
          {unsubscribed.spam + unsubscribed.bounce > 0 && `, and ${unsubscribed.spam + unsubscribed.bounce} that marked one as spam or bounced`}.
        </p>
        {campaigns.length === 0 ? (
          <p className="mt-4">No campaigns sent yet.</p>
        ) : (
          <ul className="mt-4 grid gap-3">
            {campaigns.map((c) => (
              <li key={c.id} className={`${card} flex flex-wrap items-center gap-4`}>
                <div className="min-w-0 flex-1 basis-64">
                  <h3 className="text-lg font-semibold break-words">
                    <Link to={`/admin/campaigns/${c.id}`} className="hover:underline">{c.subject}</Link>
                  </h3>
                  <p className="text-sm opacity-80">
                    To {c.audienceLabel} · {formatWhen(c.sentAt, { dateStyle: "medium", timeStyle: "short" })}{c.sentBy ? ` · by ${c.sentBy}` : ""}
                  </p>
                  <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    <Stat label="Sent" value={String(c.stats.sent)} />
                    <Stat label="Opened" value={rate(c.stats.opened, c.stats.sent)} />
                    <Stat label="Clicked" value={rate(c.stats.clicked, c.stats.sent)} />
                    <Stat label="Unsubscribed" value={String(c.stats.unsubscribed)} />
                    {c.stats.bounced + c.stats.failed > 0 && <Stat label="Didn't arrive" value={String(c.stats.bounced + c.stats.failed)} />}
                  </dl>
                </div>
                <Link to={`/admin/campaigns/${c.id}`} className={`${secondaryButton} py-2`}>Tracking</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <dt className="opacity-80">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

type FormProps = Route.ComponentProps["loaderData"] & { actionData: ActionData | undefined };

/**
 * Who it goes to, the template it starts from, its subject and its words, with Preview, Send me a
 * test, and Send, which first asks "You are about to email N people…". Templates save, update and
 * delete from here, as in Announcements.
 */
function CampaignForm(props: FormProps) {
  const formId = useId();
  // Kept while the page reloads its lists, so a second post of this form is known for the same campaign.
  const [campaignId] = useState(props.newId);
  const form = useRef<HTMLFormElement>(null);
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const sending = busy && navigation.formData?.get("intent") === "send";
  const testing = busy && navigation.formData?.get("intent") === "test";
  const errors = props.actionData?.errors ?? {};

  const [audience, setAudience] = useState<Audience | "">("");
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  // The editor starts afresh from `body` each time `round` changes.
  const [start, setStart] = useState<{ round: number; body: RichDoc | null }>({ round: 0, body: null });
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);

  const group = props.audiences.find((a) => a.key === audience);
  const open = props.templates.find((t) => t.id === templateId);
  const written = () => form.current?.querySelector<HTMLInputElement>('input[name="body"]')?.value ?? "";
  const writtenDoc = () => readRichText(written());

  function pickTemplate(id: string) {
    const template = props.templates.find((t) => t.id === id);
    const hasWriting = subject.trim() !== "" || richTextToPlain(writtenDoc()).trim() !== "";
    if (hasWriting && !confirm("Start over from this choice? What you've written so far will be replaced.")) return;
    setTemplateId(id);
    setStart((current) => ({ round: current.round + 1, body: template?.body ?? null }));
    setSubject(template?.subject ?? "");
    setNote(null);
  }

  /** What's missing before it can be previewed or sent, or null. */
  function check(needGroup: boolean): string | null {
    if (needGroup && !group) return "Choose who the email goes to first.";
    if (!subject.trim()) return "Give the email a subject first.";
    if (!richTextToPlain(writtenDoc()).trim()) return "Write the email first.";
    const unknown = unknownFields(`${subject}\n${richTextToPlain(writtenDoc())}`, CAMPAIGN_FIELDS.map((f) => f.name));
    if (unknown.length) return `${unknown.join(", ")} isn't a field campaigns fill in. Use {first name}, or take the braces off.`;
    return null;
  }

  function showPreview() {
    const problem = check(false);
    setMissing(problem);
    if (problem) return;
    const because = group?.because ?? "You're getting this email because you're on one of Limicon's lists.";
    setPreview(campaignContent({ subject, body: writtenDoc()!, because, origin: props.origin }, props.firstName, "#"));
  }

  function askToSend() {
    const problem = check(true);
    setMissing(problem);
    if (!problem) setConfirming(true);
  }

  // Templates, as in Announcements. The pop-ups sit outside the form, as forms can't hold others.
  const saver = useFetcher<CampaignTemplateOutcome>();
  const [asking, setAsking] = useState<"save" | "update" | "delete" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const saving = saver.state !== "idle";
  useEffect(() => {
    if (saver.state !== "idle" || !saver.data) return;
    if (!saver.data.ok) {
      setProblem(saver.data.problem);
      return;
    }
    setTemplateId(saver.data.id);
    setAsking(null);
    setNote(DONE[saver.data.intent]);
  }, [saver.state, saver.data]);
  const ask = (which: "save" | "update" | "delete") => {
    setProblem(null);
    setNote(null);
    setAsking(which);
  };
  const sendTemplate = (fields: Record<string, string>) => {
    setProblem(null);
    void saver.submit({ ...fields, subject, body: written() }, { method: "post", action: "/admin/campaigns/templates" });
  };

  return (
    <>
      <Form ref={form} id={formId} method="post" className="mt-5 grid gap-5">
        <input type="hidden" name="campaignId" value={campaignId} />
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="audience" className="block font-semibold">Send to</label>
            <select
              id="audience"
              name="audience"
              value={audience}
              onChange={(event) => setAudience(event.target.value as Audience | "")}
              aria-invalid={Boolean(errors.audience)}
              aria-describedby="audience-help audience-error"
              className={`${inputClass} mt-1`}
            >
              <option value="">Choose a group…</option>
              {props.audiences.map((a) => (
                <option key={a.key} value={a.key}>{a.label} ({a.count})</option>
              ))}
            </select>
            <p id="audience-help" className="mt-1 text-sm opacity-80">
              {group ? `${group.count} ${group.count === 1 ? "person" : "people"}, once each, without deactivated accounts or anyone who unsubscribed.` : "The number beside each group is how many people it reaches now."}
            </p>
            <FieldError id="audience-error" message={errors.audience} />
          </div>
          <div>
            <label htmlFor="template" className="block font-semibold">Template</label>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <select id="template" name="template" value={open?.id ?? ""} onChange={(event) => pickTemplate(event.target.value)} className={`${inputClass} min-w-0 flex-1`}>
                <option value="">Blank email</option>
                {props.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {open && props.canDeleteTemplates && (
                <button type="button" disabled={busy || saving} onClick={() => ask("delete")} className={dangerButton}>Delete template</button>
              )}
            </div>
            {open && !open.canUpdate && (
              <p className="mt-1 text-sm opacity-80">You can update only templates you made. To keep changes to this one, save them as a new template.</p>
            )}
          </div>
        </div>
        <div>
          <label htmlFor="subject" className="block font-semibold">Subject</label>
          <input
            id="subject"
            name="subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={SUBJECT_MAX}
            aria-invalid={Boolean(errors.subject)}
            aria-describedby={errors.subject ? "subject-error" : undefined}
            className={`${inputClass} mt-1`}
          />
          <FieldError id="subject-error" message={errors.subject} />
        </div>
        <div>
          <span id="body-label" className="block font-semibold">Email</span>
          <p id="body-help" className="text-sm opacity-80">
            Add images, links, headings and formatting from the toolbar. Type {"{first name}"} where each person's first name
            should go. The unsubscribe note and button are added at the bottom: see them in Preview.
          </p>
          <div className="mt-1">
            <RichTextEditor key={start.round} name="body" initial={start.body} label="Email" describedBy="body-help" />
          </div>
          <FieldError id="body-error" message={errors.body} />
        </div>
        {missing && <Problem>{missing}</Problem>}
        {errors.send && <Problem>{errors.send}</Problem>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={askToSend} className={primaryButton}>{sending ? "Sending…" : "Send"}</button>
          <button type="button" onClick={showPreview} className={`${secondaryButton} py-2 text-base`}>Preview</button>
          <button
            type="submit"
            name="intent"
            value="test"
            disabled={busy}
            onClick={(event) => {
              const problem = check(false);
              setMissing(problem);
              if (problem) event.preventDefault();
            }}
            className={`${secondaryButton} py-2 text-base`}
          >
            {testing ? "Sending the test…" : "Send me a test"}
          </button>
          <button type="button" disabled={busy || saving} onClick={() => ask(open?.canUpdate ? "update" : "save")} className={`${secondaryButton} py-2 text-base`}>
            {open?.canUpdate ? "Update template" : "Save as template"}
          </button>
        </div>
        <p role="status" className={note || props.actionData?.tested ? "text-sm font-medium" : "sr-only"}>
          {note ? `✓ ${note}` : props.actionData?.tested ? `✓ Test sent to ${props.actionData.tested}. Its Unsubscribe button works, so don't press it.` : ""}
        </p>
      </Form>

      <EmailPreview
        open={preview !== null}
        onClose={() => setPreview(null)}
        subject={preview?.subject ?? ""}
        html={preview?.html ?? ""}
        note={`Shown with your first name${props.firstName ? "" : " (“there” until you add one)"}. The Unsubscribe button works in the real email.`}
      />

      <TemplateDialog open={confirming} onClose={() => setConfirming(false)} title="Send this campaign?">
        <p className="mt-3">
          You are about to email <strong>{group?.count} {group?.count === 1 ? "person" : "people"}</strong>, in the{" "}
          <strong>{group?.label}</strong> group.
        </p>
        <p className="mt-2 text-sm opacity-80">Subject: {subject}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="submit"
            form={formId}
            name="intent"
            value="send"
            disabled={busy}
            onClick={() => setTimeout(() => setConfirming(false))}
            className={primaryButton}
          >
            {sending ? "Sending…" : `Yes, send to ${group?.count}`}
          </button>
          <button type="button" data-start-here onClick={() => setConfirming(false)} className={secondaryButton}>No</button>
        </div>
      </TemplateDialog>

      <TemplateDialog open={asking === "save"} onClose={() => setAsking(null)} title="Save as template">
        <SaveTemplate
          help="This is its name in the Template list. It saves the subject and email you have now, without sending them."
          saving={saving}
          problem={problem}
          onSave={(name) => sendTemplate({ intent: "save", name })}
          onCancel={() => setAsking(null)}
        />
      </TemplateDialog>
      <TemplateDialog open={asking === "update"} onClose={() => setAsking(null)} title="Are you sure you want to update this template?">
        <p className="mt-3">
          Selecting Yes will overwrite <strong>{open?.name}</strong> with the subject and email you have now. The previous version
          is kept in the Archive.
        </p>
        <YesNo working={saving ? "Updating…" : null} problem={problem} onYes={() => open && sendTemplate({ intent: "update", id: open.id })} onNo={() => setAsking(null)} />
      </TemplateDialog>
      <TemplateDialog open={asking === "delete"} onClose={() => setAsking(null)} title="Are you sure you want to delete this template?">
        <p className="mt-3">
          Selecting Yes will take <strong>{open?.name}</strong> off the Template list for everyone. What you've written here will
          stay. The template is kept in the Archive, where an admin can restore it.
        </p>
        <YesNo working={saving ? "Deleting…" : null} problem={problem} onYes={() => open && sendTemplate({ intent: "delete", id: open.id })} onNo={() => setAsking(null)} />
      </TemplateDialog>
    </>
  );
}

const DONE = {
  save: "Saved as a template. It's now in the Template list.",
  update: "Template updated.",
  delete: "Template deleted. Admins can restore it from the Archive.",
};
