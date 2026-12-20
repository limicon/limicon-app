import { useEffect, useRef, useState } from "react";

import { AddedFormProvider, AddedQuestions, AddedSections, useShown } from "~/components/added-questions";
import { card, inputClass, secondaryButton } from "~/components/admin-ui";
import type { AddedAnswer, FormAdditions } from "~/lib/form-builder";
import type { Wording } from "~/lib/form-wording";
import {
  CONTENT_ACCEPT,
  CONTENT_MAX_BYTES,
  contentExtension,
  contentFileUrl,
  fileSize,
  FILES_MAX,
  guessRole,
  PART_BYTES,
  RECORDING_FILES_MAX,
  RECORDING_ROLES,
  type ContentFile,
  type RecordingFile,
  type SessionContent,
} from "~/lib/session-content";

/**
 * The Submit your session content questions, in the wording admins set (app/lib/form-wording.ts),
 * with the questions and sections they added. The members' form shows them, and so does the
 * console's preview, where `preview` turns the file pickers off, so nothing is uploaded.
 */

const question = "block font-medium";
const help = "block text-sm opacity-80";
const errorText = "mt-1 block text-sm font-semibold text-[#B3261E] dark:text-[#F2B8B5]";

type Props = {
  wording: Wording;
  additions: FormAdditions;
  saved: (SessionContent & { added?: AddedAnswer[] }) | null;
  errors: Record<string, string>;
  onBusy: (busy: boolean) => void;
  /** The session's recording is for its participants only, which the hint then says. */
  participantsOnly?: boolean;
  preview?: boolean;
};

export function ContentQuestions(props: Props) {
  const { saved } = props;
  const kinds = [...(saved?.recordingLink ? ["link"] : []), ...(saved?.recordingFiles.length ? ["file"] : [])];
  return (
    <AddedFormProvider formId="session-content" additions={props.additions} saved={saved?.added} errors={props.errors} initial={{ recordingKinds: kinds }}>
      <ContentBody {...props} initialKinds={kinds} />
    </AddedFormProvider>
  );
}

function ContentBody({ wording: w, saved, errors, onBusy, participantsOnly, preview, initialKinds }: Props & { initialKinds: string[] }) {
  const shown = useShown();
  const [kinds, setKinds] = useState(new Set(initialKinds));
  const [busy, setBusy] = useState({ files: false, recording: false });
  useEffect(() => onBusy(busy.files || busy.recording), [busy, onBusy]);
  const toggle = (kind: string, on: boolean) =>
    setKinds((now) => {
      const next = new Set(now);
      if (on) next.add(kind);
      else next.delete(kind);
      return next;
    });
  return (
    <>
      {shown("files") && (
        <div className={`${card} grid gap-2`}>
          <span className={question} id="files-label">{w.files}</span>
          <span className={help}>{w.filesHelp}</span>
          <FileUploads
            name="file"
            labelledBy="files-label"
            max={FILES_MAX}
            initial={saved?.files ?? []}
            onBusy={(on) => setBusy((now) => ({ ...now, files: on }))}
            preview={preview}
          />
          {errors.files && <span className={errorText}>{errors.files}</span>}
        </div>
      )}
      <AddedQuestions slot="files" />
      <AddedSections slot="files" />

      {shown("recording") && (
        <fieldset className={`${card} grid gap-3`}>
          <legend className={`${question} float-left w-full`}>{w.recording}</legend>
          <span className={help}>
            {w.recordingHelp}
            {participantsOnly && <strong className="font-semibold"> This session is set to “Session participants only.”</strong>}
          </span>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="recordingKinds" value="link" checked={kinds.has("link")} onChange={(e) => toggle("link", e.target.checked)} />
            {w.link}
          </label>
          {kinds.has("link") && (
            <label className="ml-6 grid gap-1">
              <span className="text-sm font-medium">{w.linkLabel}</span>
              <input
                type="url"
                name="recordingLink"
                inputMode="url"
                placeholder="https://"
                defaultValue={saved?.recordingLink ?? ""}
                maxLength={2000}
                aria-invalid={errors.recordingLink ? true : undefined}
                className={`${inputClass} max-w-xl`}
              />
              {errors.recordingLink && <span className={errorText}>{errors.recordingLink}</span>}
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" name="recordingKinds" value="file" checked={kinds.has("file")} onChange={(e) => toggle("file", e.target.checked)} />
            {w.file}
          </label>
          {/* Kept on the page while unticked, so files already uploaded come back if it's ticked again. */}
          <div className="ml-6 grid gap-1" hidden={!kinds.has("file")}>
            <span className="text-sm font-medium" id="recording-files-label">{w.fileLabel}</span>
            <span className={help}>{w.fileHelp}</span>
            <FileUploads
              name="recordingFile"
              labelledBy="recording-files-label"
              max={RECORDING_FILES_MAX}
              initial={saved?.recordingFiles ?? []}
              roles
              disabled={!kinds.has("file")}
              onBusy={(on) => setBusy((now) => ({ ...now, recording: on }))}
              preview={preview}
            />
            {errors.recordingFiles && <span className={errorText}>{errors.recordingFiles}</span>}
          </div>
        </fieldset>
      )}
      <AddedQuestions slot="recording" />
      <AddedSections slot="recording" />
    </>
  );
}

type Uploading = { name: string; sent: number; size: number };

/**
 * Files added one at a time, up to `max`: each uploads as soon as it's chosen, in parts, with a
 * progress bar. The form posts each as JSON in a hidden field named `name`; with `roles`, each
 * also has a picker for what it is, named `recordingRole.<key>`.
 */
function FileUploads({
  name,
  labelledBy,
  max,
  initial,
  roles = false,
  disabled = false,
  onBusy,
  preview,
}: {
  name: string;
  labelledBy: string;
  max: number;
  initial: (ContentFile | RecordingFile)[];
  roles?: boolean;
  disabled?: boolean;
  onBusy: (busy: boolean) => void;
  preview?: boolean;
}) {
  const [files, setFiles] = useState<(ContentFile & { role?: string })[]>(initial);
  const [uploading, setUploading] = useState<Uploading | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => () => cancel.current?.abort(), []);

  async function add(file: File) {
    setError(null);
    if (!contentExtension(file.name)) {
      setError("That type of file can't be added. Try a PDF, a Word, PowerPoint or Keynote file, a picture, a video, an audio file or a transcript.");
      return;
    }
    if (file.size === 0) return setError("That file is empty.");
    if (file.size > CONTENT_MAX_BYTES) return setError(`Files can be up to ${fileSize(CONTENT_MAX_BYTES)}.`);
    const controller = new AbortController();
    cancel.current = controller;
    setUploading({ name: file.name, sent: 0, size: file.size });
    onBusy(true);
    try {
      const key = await uploadInParts(file, controller.signal, (sent) => setUploading({ name: file.name, sent, size: file.size }));
      setFiles((now) => [...now, { key, name: file.name, size: file.size, ...(roles ? { role: guessRole(file.name) } : {}) }]);
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : "That file didn't upload. Try again.");
    } finally {
      cancel.current = null;
      setUploading(null);
      onBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }

  return (
    <div className="grid gap-2" role="group" aria-labelledby={labelledBy}>
      {files.length > 0 && (
        <ul className="grid gap-2">
          {files.map((f) => (
            <li key={f.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-brand-c9dadc px-3 py-2 dark:border-brand-24363b">
              <input type="hidden" name={name} value={JSON.stringify(f)} disabled={disabled} />
              <a href={contentFileUrl(f.key)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-words underline">
                {f.name}
              </a>
              <span className="text-sm opacity-80">{fileSize(f.size)}</span>
              {roles && (
                <label className="flex items-center gap-1 text-sm">
                  <span className="sr-only">What {f.name} is</span>
                  <select name={`recordingRole.${f.key}`} defaultValue={f.role ?? guessRole(f.name)} disabled={disabled} className={`${inputClass} py-1`}>
                    {RECORDING_ROLES.map((role) => (
                      <option key={role.value} value={role.value}>{role.label}</option>
                    ))}
                  </select>
                </label>
              )}
              <button type="button" onClick={() => setFiles((now) => now.filter((other) => other.key !== f.key))} className="text-sm underline">
                Remove<span className="sr-only"> {f.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {uploading ? (
        <div className="grid gap-1" role="status">
          <span className="text-sm">
            Uploading {uploading.name}: {Math.floor((uploading.sent / uploading.size) * 100)}%
          </span>
          <progress value={uploading.sent} max={uploading.size} className="w-full max-w-md" />
          <span>
            <button type="button" onClick={() => cancel.current?.abort()} className="text-sm underline">Cancel upload</button>
          </span>
        </div>
      ) : files.length < max ? (
        <label className="grid max-w-md gap-1">
          <span className="text-sm font-medium">{files.length === 0 ? "Add a file" : "Add another file"}</span>
          <input
            ref={picker}
            type="file"
            accept={CONTENT_ACCEPT}
            disabled={preview || disabled}
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen) void add(chosen);
            }}
            className={`${secondaryButton} text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-e3eef0 file:px-3 file:py-1 dark:file:bg-brand-24363b`}
          />
        </label>
      ) : (
        <p className="text-sm">That's the most files you can add here. Remove one to add another.</p>
      )}
      {error && <p role="alert" className={errorText}>{error}</p>}
    </div>
  );
}

async function post<T>(step: string, body: BodyInit, signal: AbortSignal, query = ""): Promise<T> {
  const response = await fetch(`/members/content/upload?step=${step}${query}`, { method: "POST", body, signal });
  const result = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "That file didn't upload. Try again.");
  return result;
}

/**
 * Uploads a file in parts of PART_BYTES, so large recordings never meet a request's size limit,
 * retrying a part that fails up to three times. Returns the stored file's key.
 */
async function uploadInParts(file: File, signal: AbortSignal, onProgress: (sent: number) => void): Promise<string> {
  const { key, uploadId } = await post<{ key: string; uploadId: string }>("start", JSON.stringify({ name: file.name, size: file.size }), signal);
  const ids = `&key=${encodeURIComponent(key)}&uploadId=${encodeURIComponent(uploadId)}`;
  try {
    const parts: { partNumber: number; etag: string }[] = [];
    const count = Math.max(1, Math.ceil(file.size / PART_BYTES));
    for (let index = 0; index < count; index++) {
      const chunk = file.slice(index * PART_BYTES, (index + 1) * PART_BYTES);
      let attempt = 0;
      for (;;) {
        try {
          const { etag } = await post<{ etag: string }>("part", chunk, signal, `${ids}&part=${index + 1}`);
          parts.push({ partNumber: index + 1, etag });
          break;
        } catch (problem) {
          if (signal.aborted || ++attempt >= 3) throw problem;
        }
      }
      onProgress(Math.min(file.size, (index + 1) * PART_BYTES));
    }
    await post("complete", JSON.stringify({ parts }), signal, ids);
    return key;
  } catch (problem) {
    // Frees the parts already stored. The page may be gone, so it doesn't wait.
    void fetch(`/members/content/upload?step=abort${ids}`, { method: "POST", keepalive: true }).catch(() => null);
    throw problem;
  }
}
