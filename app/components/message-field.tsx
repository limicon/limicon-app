import { useEffect, useRef, useState, type ReactNode } from "react";

import { SocialEditor, type SocialEditorProps } from "~/components/social-editor";
import { shrinkImage } from "~/lib/image-shrink";
import { extensionOf, IMAGE_ACCEPT, MEDIA_TYPES } from "~/lib/media";

type Picture = { key: string; url: string };

type PictureProps = {
  /** /upload/photo for comments. Chats and the admins' discussions have their own, which keep their pictures private. */
  endpoint: "/upload/photo" | "/members/chats/pictures" | "/admin/discussions/pictures";
  initialPicture?: Picture | null;
};

/** The formatted box for a Community comment or chat message, which can have a picture. */
export function MessageField({ endpoint, initialPicture, ...editor }: Omit<SocialEditorProps, "kind" | "canSendEmpty"> & PictureProps) {
  return (
    <WithPicture endpoint={endpoint} initialPicture={initialPicture}>
      {(hasPicture) => <SocialEditor {...editor} kind="message" canSendEmpty={hasPicture} />}
    </WithPicture>
  );
}

/**
 * Adds one picture or GIF to the text box in `children`, with a button beside it. Members can also
 * paste one or drop it on the box. It uploads to `endpoint` straight away, and its key posts as
 * `imageKey`. A picture can be sent without words, so the box is told when there is one.
 */
export function WithPicture({ endpoint, initialPicture = null, children }: PictureProps & { children: (hasPicture: boolean) => ReactNode }) {
  const [picture, setPicture] = useState(initialPicture);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Sending mid-upload would leave the picture out, so the form waits for it. This runs before
  // React Router's own submit handler, which skips a prevented submit.
  useEffect(() => {
    const form = input.current?.form;
    if (!form || !busy) return;
    const hold = (event: SubmitEvent) => {
      event.preventDefault();
      setProblem("Wait for the picture to finish uploading, then send.");
    };
    form.addEventListener("submit", hold);
    return () => form.removeEventListener("submit", hold);
  }, [busy]);

  async function upload(file: File) {
    if (busy) return;
    setProblem(null);
    setBusy(true);
    try {
      // Shrinks a photo first (app/lib/image-shrink.ts); GIFs go as they are.
      file = await shrinkImage(file);
      const body = new FormData();
      // A pasted picture may come without a name, which is where the server reads its type.
      const typed = MEDIA_TYPES[extensionOf(file.name)]?.image;
      body.set("file", file, typed ? file.name : `picture.${file.type.replace(/^image\//, "")}`);
      const response = await fetch(endpoint, { method: "POST", body });
      const result = (await response.json().catch(() => null)) as (Partial<Picture> & { error?: string }) | null;
      if (!response.ok || !result?.key || !result.url) throw new Error(result?.error ?? "The upload didn't work. Try again.");
      setPicture({ key: result.key, url: result.url });
      setProblem(null);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Takes a pasted or dropped picture before the editor sees it, and leaves anything else to the editor. */
  function take(event: React.SyntheticEvent, data: DataTransfer) {
    const file = [...data.files].find((f) => f.type.startsWith("image/"));
    // Text copied from a document can bring a picture of itself along: that's still text.
    if (!file || data.getData("text/plain")) return;
    event.preventDefault();
    event.stopPropagation();
    void upload(file);
  }

  return (
    <div
      className="min-w-0 flex-1"
      onPasteCapture={(event) => take(event, event.clipboardData)}
      onDropCapture={(event) => take(event, event.dataTransfer)}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
    >
      <input type="hidden" name="imageKey" value={picture?.key ?? ""} />
      {/* The button stretches to the text box's height and takes its border and tint, so the two read as one bar. */}
      <div className="flex items-stretch gap-1">
        {children(Boolean(picture))}
        <button
          type="button"
          title="Add a picture or GIF"
          aria-label="Add a picture or GIF"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="flex shrink-0 items-center rounded-lg border border-brand-9db5b9 bg-white px-2.5 hover:bg-brand-f4f7f7 disabled:opacity-50 dark:border-brand-3a5359 dark:bg-brand-0f1c1e dark:hover:bg-white/10"
        >
          <PhotoIcon />
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      {picture && (
        <div className="relative mt-2 w-fit">
          <img src={picture.url} alt="Your picture" className="max-h-32 rounded-lg border border-brand-c9dadc dark:border-brand-24363b" />
          <button
            type="button"
            title="Remove the picture"
            aria-label="Remove the picture"
            onClick={() => setPicture(null)}
            className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-black/70 text-sm text-white hover:bg-black"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>
      )}
      {busy && <p role="status" className="mt-1 text-sm">Uploading…</p>}
      {problem && <p role="alert" className="mt-1 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
    </div>
  );
}

/** Two stacked photos, the front one a sun over hills, in the area's own color (`--photo-icon` in app.css). */
function PhotoIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6">
      <rect x="5" y="2" width="17" height="15" rx="3" fill="var(--photo-icon)" opacity="0.55" />
      <rect x="2" y="6" width="17" height="15" rx="3" fill="var(--photo-icon)" />
      <circle cx="7.5" cy="10.5" r="1.8" fill="#fff" />
      <path d="M4 19l4.5-5 3 3 2.5-2.5L17.5 19z" fill="#fff" />
    </svg>
  );
}

/** A comment's or message's picture, which opens full size in a new tab. */
export function MessagePicture({ src, from, className = "" }: { src: string; from: string; className?: string }) {
  return (
    <a href={src} target="_blank" rel="noopener" className={`block w-fit ${className}`}>
      <img src={src} alt={`Picture from ${from} (opens in a new tab)`} loading="lazy" className="max-h-64 max-w-full rounded-lg" />
    </a>
  );
}
