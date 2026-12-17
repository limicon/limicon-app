import { useRef, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";

import { FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { EmailPreview } from "~/components/email-preview";
import { EmailTabs } from "~/components/email-tabs";
import { RichTextEditor } from "~/components/rich-text-editor";
import { Problem } from "~/components/template-dialogs";
import { servicesContext } from "~/context";
import { findAutomation, sampleValues } from "~/lib/automations";
import { getAutomationText, resetAutomationText, saveAutomationText } from "~/lib/automations.server";
import { SUBJECT_MAX } from "~/lib/campaigns";
import { fillDoc, fillText, unknownFields } from "~/lib/email-fields";
import { emailHtml } from "~/lib/email-html";
import { readRichText, richTextToPlain } from "~/lib/rich-text";
import { requirePrivilege } from "~/middleware/services.server";
import type { Route } from "./+types/automation-edit";

export const middleware: Route.MiddlewareFunction[] = [requirePrivilege("admin", "email")];

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `${loaderData?.automation.name ?? "Automation"} · Automations · Admin · Limicon` }];
}

export async function loader({ context, params }: Route.LoaderArgs) {
  const services = context.get(servicesContext);
  const automation = findAutomation(params.key);
  if (!automation) throw data("Not found", { status: 404 });
  const [text, privileges] = await Promise.all([getAutomationText(services.db(), automation), services.privileges()]);
  const { body: original, ...about } = automation;
  return { automation: about, original, text, privileges: [...privileges], origin: services.settings.appUrl };
}

type ActionData = { errors: { subject?: string; body?: string } };

/** Saves the wording, or puts back the original. */
export async function action({ context, params, request }: Route.ActionArgs) {
  const services = context.get(servicesContext);
  const automation = findAutomation(params.key);
  if (!automation) throw data("Not found", { status: 404 });
  const form = await request.formData();
  if (form.get("intent") === "reset") {
    await resetAutomationText(services.db(), automation.key);
    throw redirect(`/admin/automations?reset=${automation.key}`);
  }
  const subject = typeof form.get("subject") === "string" ? (form.get("subject") as string).replace(/\s+/g, " ").trim() : "";
  const body = readRichText(form.get("body"));
  const errors: ActionData["errors"] = {};
  const allowed = automation.fields.map((f) => f.name);
  if (!subject) errors.subject = "Give the email a subject.";
  else if ([...subject].length > SUBJECT_MAX) errors.subject = `Keep the subject to ${SUBJECT_MAX} characters.`;
  else if (unknownFields(subject, allowed).length) errors.subject = unknownMessage(unknownFields(subject, allowed));
  if (!body || !richTextToPlain(body).trim()) errors.body = "Write the email.";
  else if (unknownFields(richTextToPlain(body), allowed).length) errors.body = unknownMessage(unknownFields(richTextToPlain(body), allowed));
  if (errors.subject || errors.body) return data<ActionData>({ errors }, { status: 400 });
  await saveAutomationText(services.db(), automation.key, { subject, body: body!, userId: services.viewer!.userId });
  throw redirect(`/admin/automations?saved=${automation.key}`);
}

function unknownMessage(fields: string[]): string {
  return `${fields.join(", ")} ${fields.length === 1 ? "isn't a field" : "aren't fields"} this email fills in. Use one from the list, or take the braces off.`;
}

/** One automated email's subject and exact wording, with the fields it fills in, a preview, and putting back the original. */
export default function AutomationEdit({ loaderData, actionData }: Route.ComponentProps) {
  const { automation, text, original, origin } = loaderData;
  const busy = useNavigation().state !== "idle";
  const form = useRef<HTMLFormElement>(null);
  const [subject, setSubject] = useState(text.subject);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  // The editor starts afresh from `body` each time `round` changes.
  const [start, setStart] = useState({ round: 0, body: text.body });
  const errors = actionData?.errors ?? {};
  const samples = sampleValues({ ...automation, body: original });

  function showPreview() {
    const doc = readRichText(form.current?.querySelector<HTMLInputElement>('input[name="body"]')?.value ?? "");
    if (!doc) return setMissing("Write the email first.");
    setMissing(null);
    setPreview({ subject: fillText(subject, samples), html: emailHtml(fillDoc(doc, samples), origin) });
  }

  return (
    <>
      <EmailTabs privileges={loaderData.privileges} />
      <p className="mb-2">
        <Link to="/admin/automations" className="underline">← Automations</Link>
      </p>
      <h2 className="text-2xl font-semibold">{automation.name}</h2>
      <p className="mt-1 max-w-[68ch]">{automation.when}</p>
      {!automation.sending && (
        <p className="mt-2 max-w-[68ch] text-sm opacity-80">
          The app doesn't send this one yet. Its wording saved here is what it will use once its sending is built.
        </p>
      )}
      <Form ref={form} method="post" className="mt-6 grid gap-5">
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
          <span className="block font-semibold">Email</span>
          <div className="mt-1">
            <RichTextEditor key={start.round} name="body" initial={start.body} label="Email" describedBy="fields-help" />
          </div>
          <FieldError id="body-error" message={errors.body} />
        </div>
        <div id="fields-help" className="text-sm">
          <p className="font-semibold">Fields this email fills in</p>
          <p className="opacity-80">Type one, braces and all, where it should go.</p>
          <ul className="mt-1 grid gap-0.5">
            {automation.fields.map((f) => (
              <li key={f.name}>
                <code className="rounded-lg bg-black/5 px-1 dark:bg-white/10">{`{${f.name}}`}</code> {f.help}
              </li>
            ))}
          </ul>
        </div>
        {missing && <Problem>{missing}</Problem>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" onClick={showPreview} className={`${secondaryButton} py-2 text-base`}>Preview</button>
          <button
            type="button"
            onClick={() => {
              setSubject(automation.subject);
              setStart((current) => ({ round: current.round + 1, body: original }));
            }}
            className={`${secondaryButton} py-2 text-base`}
          >
            Start again from the original
          </button>
          <Link to="/admin/automations" className={`${secondaryButton} py-2 text-base`}>Cancel</Link>
          {text.edited && (
            <ConfirmButton
              name="intent"
              value="reset"
              message="Put back the original wording now? The edited version is kept in the Archive."
              className="ml-auto rounded-lg px-3 py-1.5 text-sm font-semibold text-[#B3261E] hover:bg-[#B3261E]/10 dark:text-[#F2B8B5]"
            >
              Reset to original
            </ConfirmButton>
          )}
        </div>
      </Form>
      <EmailPreview
        open={preview !== null}
        onClose={() => setPreview(null)}
        subject={preview?.subject ?? ""}
        html={preview?.html ?? ""}
        note="Fields are shown with sample values."
      />
    </>
  );
}
