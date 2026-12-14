import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Form, Link, useFetcher, useNavigation } from "react-router";

import { dangerButton, FieldError, inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { RichTextEditor } from "~/components/rich-text-editor";
import { readRichText, richTextToPlain, type RichDoc } from "~/lib/rich-text";
import { POST_TITLE_MAX, TEMPLATE_NAME_MAX, type UpdateTemplate } from "~/lib/updates";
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
        <SaveTemplate saving={saving} problem={problem} onSave={(name) => send({ intent: "save", name })} onCancel={() => setAsking(null)} />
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

/** Answers an "are you sure" pop-up, which starts on No. */
function YesNo({ working, problem, onYes, onNo }: { working: string | null; problem: string | null; onYes: () => void; onNo: () => void }) {
  return (
    <>
      {problem && <Problem>{problem}</Problem>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" disabled={working !== null} onClick={onYes} className={primaryButton}>{working ?? "Yes"}</button>
        <button type="button" data-start-here onClick={onNo} className={secondaryButton}>No</button>
      </div>
    </>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="mt-3 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{children}</p>;
}

/** A pop-up whose contents are made afresh each time it opens. */
function TemplateDialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      // A stray Enter shouldn't overwrite or delete a template, so those pop-ups start on No.
      el.querySelector<HTMLElement>("[data-start-here]")?.focus();
    } else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-lg p-6 text-brand-15383f backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <h2 id={id} className="text-lg font-semibold">{title}</h2>
      {open && children}
    </dialog>
  );
}

/** Asks what to call a new template. */
function SaveTemplate({ saving, problem, onSave, onCancel }: {
  saving: boolean;
  problem: string | null;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const id = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) onSave(name);
      }}
    >
      <label htmlFor={id} className="mt-4 block font-medium">Title of the template</label>
      <input
        id={id}
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        maxLength={TEMPLATE_NAME_MAX}
        autoComplete="off"
        className={`${inputClass} mt-1`}
      />
      <p className="mt-2 text-sm opacity-80">This is its name in the Start from list. It saves the title and post you have now, without posting them.</p>
      {problem && <Problem>{problem}</Problem>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={saving || !name.trim()} className={primaryButton}>{saving ? "Saving…" : "Save template"}</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}
