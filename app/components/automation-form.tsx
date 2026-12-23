import { useId, useRef, useState } from "react";
import { Form, Link, useNavigation } from "react-router";

import { FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { ConfirmButton } from "~/components/confirm-button";
import { EmailPreview } from "~/components/email-preview";
import { RichTextEditor } from "~/components/rich-text-editor";
import { Problem } from "~/components/template-dialogs";
import type { AutomationErrors } from "~/lib/automation-form";
import { sampleValues, type Automation } from "~/lib/automations";
import { SUBJECT_MAX } from "~/lib/campaigns";
import { fillDoc, fillText } from "~/lib/email-fields";
import { emailHtml } from "~/lib/email-html";
import { readRichText, type RichDoc } from "~/lib/rich-text";

/**
 * An automated email's subject and exact wording, with the fields it fills in, a preview, and putting
 * back the original. Emails → Automations and Limicon Events → Tickets both edit with it, posting to their
 * own page. `cancelTo` is where Cancel goes; without it there's no Cancel.
 */
export function AutomationForm({
  automation,
  text,
  origin,
  errors,
  cancelTo,
}: {
  automation: Automation;
  text: { subject: string; body: RichDoc; edited: boolean };
  origin: string;
  errors: AutomationErrors;
  cancelTo?: string;
}) {
  const busy = useNavigation().state !== "idle";
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [subject, setSubject] = useState(text.subject);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  // The editor starts afresh from `body` each time `round` changes.
  const [start, setStart] = useState({ round: 0, body: text.body });
  const samples = sampleValues(automation);

  function showPreview() {
    const doc = readRichText(form.current?.querySelector<HTMLInputElement>('input[name="body"]')?.value ?? "");
    if (!doc) return setMissing("Write the email first.");
    setMissing(null);
    setPreview({ subject: fillText(subject, samples), html: emailHtml(fillDoc(doc, samples), origin) });
  }

  return (
    <>
      <Form ref={form} method="post" className="grid gap-5">
        <input type="hidden" name="automation" value={automation.key} />
        <div>
          <label htmlFor={`${id}-subject`} className="block font-semibold">Subject</label>
          <input
            id={`${id}-subject`}
            name="subject"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={SUBJECT_MAX}
            aria-invalid={Boolean(errors.subject)}
            aria-describedby={errors.subject ? `${id}-subject-error` : undefined}
            className={`${inputClass} mt-1`}
          />
          <FieldError id={`${id}-subject-error`} message={errors.subject} />
        </div>
        <div>
          <span className="block font-semibold">Email</span>
          <div className="mt-1">
            <RichTextEditor key={start.round} name="body" initial={start.body} label="Email" describedBy={`${id}-fields`} />
          </div>
          <FieldError id={`${id}-body-error`} message={errors.body} />
        </div>
        <div id={`${id}-fields`} className="text-sm">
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
          <button type="submit" name="intent" value="save-wording" disabled={busy} className={primaryButton}>{busy ? "Saving…" : "Save"}</button>
          <button type="button" onClick={showPreview} className={`${secondaryButton} py-2 text-base`}>Preview</button>
          <button
            type="button"
            onClick={() => {
              setSubject(automation.subject);
              setStart((current) => ({ round: current.round + 1, body: automation.body }));
            }}
            className={`${secondaryButton} py-2 text-base`}
          >
            Start again from the original
          </button>
          {cancelTo && <Link to={cancelTo} className={`${secondaryButton} py-2 text-base`}>Cancel</Link>}
          {text.edited && (
            <ConfirmButton
              name="intent"
              value="reset-wording"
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
