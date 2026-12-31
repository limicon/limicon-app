import { useEffect, useRef, useState } from "react";
import { Form, Link, useFetcher, useNavigation } from "react-router";

import { dangerButton, FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { RichTextEditor } from "~/components/rich-text-editor";
import { SaveTemplate, TemplateDialog, YesNo } from "~/components/template-dialogs";
import { readRichText, richTextToPlain, type RichDoc } from "~/lib/rich-text";
import { POST_TITLE_MAX, type UpdateTemplate } from "~/lib/updates";
import type { TemplateOutcome } from "~/routes/members/updates-templates";

/**
 * The form for writing an update: a title and a body in the rich text editor, with images, files,
 * links and formatting. With `templates`, for a new post, it can start from scratch or from one.
 * The post can also be saved as a new template, or over the open one when the viewer can update
 * it, and with `canDeleteTemplates`, for admins, the open one can be deleted. None of these posts
 * it or loses what's written.
 */
export function UpdatePostForm(props: {
  initial: { title: string; body: RichDoc | null };
  errors?: { title?: string; body?: string };
  submitLabel: string;
  templates?: UpdateTemplate[];
  canDeleteTemplates?: boolean;
  /** For a new post: the Email dropdown, choosing who also gets it by email. */
  offerEmail?: boolean;
}) {
  // The editor starts afresh from `body` each time `round` changes.
  const [start, setStart] = useState({ round: 0, body: props.initial.body });
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState(props.initial.title);
  const busy = useNavigation().state !== "idle";
  const form = useRef<HTMLFormElement>(null);

  const open = props.templates?.find((t) => t.id === templateId);
  const written = () => form.current?.querySelector<HTMLInputElement>('input[name="body"]')?.value ?? "";

  function pickTemplate(id: string) {
    const template = props.templates?.find((t) => t.id === id);
    const hasWriting = title.trim() !== "" || richTextToPlain(readRichText(written())).trim() !== "";
    if (hasWriting && !confirm("Start over from this choice? What you've written in the post so far will be replaced.")) return;
    setTemplateId(id);
    setStart((current) => ({ round: current.round + 1, body: template?.body ?? null }));
    setTitle(template?.title ?? "");
    setNote(null);
  }

  // Saving a template. The pop-ups sit outside the post's form, as forms can't hold others.
  const saver = useFetcher<TemplateOutcome>();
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
    // By now the list has been loaded again, so a new template is in it, and a deleted one isn't.
    // Only which template is open changes: what's written stays as it is.
    setTemplateId(saver.data.id);
    setAsking(null);
    setNote(DONE[saver.data.intent]);
  }, [saver.state, saver.data]);
  const ask = (which: "save" | "update" | "delete") => {
    setProblem(null);
    setNote(null);
    setAsking(which);
  };
  const send = (fields: Record<string, string>) => {
    setProblem(null);
    void saver.submit({ ...fields, title, body: written() }, { method: "post", action: "/members/updates/templates" });
  };

  return (
    <>
      <Form ref={form} method="post" className="grid gap-5">
        {props.templates && (
          <div>
            <label htmlFor="template" className="block font-semibold">Start from</label>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <select
                id="template"
                name="template"
                value={open?.id ?? ""}
                onChange={(event) => pickTemplate(event.target.value)}
                className={`${inputClass} max-w-xs`}
              >
                <option value="">Blank post</option>
                {props.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {open && props.canDeleteTemplates && (
                <button type="button" disabled={busy || saving} onClick={() => ask("delete")} className={dangerButton}>Delete template</button>
              )}
            </div>
            {open && !open.canUpdate && (
              <p className="mt-2 text-sm opacity-80">
                You can update only templates you made. To keep changes to this one, save them as a new template.
              </p>
            )}
          </div>
        )}
        <div>
          <label htmlFor="title" className="block font-semibold">Title</label>
          <input
            id="title"
            name="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={POST_TITLE_MAX}
            aria-invalid={Boolean(props.errors?.title)}
            aria-describedby={props.errors?.title ? "title-error" : undefined}
            className={`${inputClass} mt-1`}
          />
          <FieldError id="title-error" message={props.errors?.title} />
        </div>
        <div>
          <span id="body-label" className="block font-semibold">Post</span>
          <p id="body-help" className="text-sm opacity-80">Add images, files, links, headings and formatting from the toolbar.</p>
          <div className="mt-1">
            <RichTextEditor key={start.round} name="body" initial={start.body} label="Post" describedBy="body-help" />
          </div>
          <FieldError id="body-error" message={props.errors?.body} />
        </div>
        {props.offerEmail && (
          <div>
            <label htmlFor="email" className="block font-semibold">Email</label>
            <select id="email" name="email" defaultValue="chose" aria-describedby="email-help" className={`${inputClass} mt-1 max-w-md`}>
              <option value="chose">Email members who chose Announcements emails</option>
              <option value="all">Email all members, regardless of their settings</option>
              <option value="none">Don't email it</option>
            </select>
            <p id="email-help" className="mt-1 text-sm opacity-80">
              “All members” is for notices everyone needs, never promotion: it reaches members who turned Announcements emails off.
            </p>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy || saving} className={primaryButton}>{busy ? "Saving…" : props.submitLabel}</button>
          {props.templates && (
            <button type="button" disabled={busy || saving} onClick={() => ask(open?.canUpdate ? "update" : "save")} className={`${secondaryButton} py-2 text-base`}>
              {open?.canUpdate ? "Update template" : "Save as template"}
            </button>
          )}
          <Link to="/members/updates" className={`${secondaryButton} py-2 text-base`}>Cancel</Link>
        </div>
        <p role="status" className={note ? "text-sm font-medium" : "sr-only"}>{note && `✓ ${note}`}</p>
      </Form>

      <TemplateDialog open={asking === "save"} onClose={() => setAsking(null)} title="Save as template">
        <SaveTemplate help="This is its name in the Start from list. It saves the title and post you have now, without posting them." saving={saving} problem={problem} onSave={(name) => send({ intent: "save", name })} onCancel={() => setAsking(null)} />
      </TemplateDialog>
      <TemplateDialog open={asking === "update"} onClose={() => setAsking(null)} title="Are you sure you want to update this template?">
        <p className="mt-3">
          Selecting Yes will overwrite the previous version of <strong>{open?.name}</strong> with the title and post you have
          now. The previous version is kept in the Archive, where an admin can bring it back.
        </p>
        <YesNo working={saving ? "Updating…" : null} problem={problem} onYes={() => open && send({ intent: "update", id: open.id })} onNo={() => setAsking(null)} />
      </TemplateDialog>
      <TemplateDialog open={asking === "delete"} onClose={() => setAsking(null)} title="Are you sure you want to delete this template?">
        <p className="mt-3">
          Selecting Yes will take <strong>{open?.name}</strong> off the Start from list for everyone. Posts already made from
          it won't change, and what you've written here will stay. The template is kept in the Archive, where an admin can
          restore it.
        </p>
        <YesNo working={saving ? "Deleting…" : null} problem={problem} onYes={() => open && send({ intent: "delete", id: open.id })} onNo={() => setAsking(null)} />
      </TemplateDialog>
    </>
  );
}

const DONE = {
  save: "Saved as a template. It's now in the Start from list.",
  update: "Template updated.",
  delete: "Template deleted. Admins can restore it from the Archive.",
};
