import { useEffect, useId, useState } from "react";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import type { SharePreview } from "~/lib/share-preview";

/**
 * A page's link, to copy, email or send with the device's own share menu. `body` writes the email
 * around the link's whole address, which is known only in the browser.
 */
export function ShareLink({ path, label, subject, body }: { path: string; label: string; subject: string; body: (url: string) => string }) {
  const id = useId();
  const [url, setUrl] = useState(path);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setUrl(new URL(path, window.location.origin).href);
    setCanShare(typeof navigator.share === "function");
  }, [path]);
  return (
    <>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <input id={id} readOnly value={url} onFocus={(event) => event.currentTarget.select()} className={`${inputClass} text-sm`} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}
          className={primaryButton}
        >
          {copied ? "✓ Copied" : "Copy link"}
        </button>
        <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body(url))}`} className={`${secondaryButton} py-2`}>
          Email
        </a>
        {canShare && (
          <button type="button" onClick={() => navigator.share({ title: subject, url }).catch(() => {})} className={`${secondaryButton} py-2`}>
            More…
          </button>
        )}
      </div>
    </>
  );
}

/** The card apps make of a link to the home page (app/lib/share-preview.ts). */
export function SharePreviewCard({ preview }: { preview: SharePreview }) {
  return (
    <figure className="grid gap-1.5">
      <figcaption className="text-sm font-medium">How the link looks in most apps</figcaption>
      <div className="overflow-hidden rounded-lg border border-brand-c9dadc dark:border-brand-24363b">
        <img src={preview.image} alt="" className={preview.wide ? "aspect-[1.91/1] w-full object-cover" : "mx-auto mt-3 h-24 rounded-lg"} />
        <div className="grid gap-0.5 p-3 text-sm">
          <p className="font-semibold break-words">{preview.title}</p>
          {preview.description && <p className="line-clamp-2 opacity-80">{preview.description}</p>}
        </div>
      </div>
    </figure>
  );
}

/** An email inviting someone to Limicon, in the event's own words. */
export const shareEmail = (preview: SharePreview) => (url: string) =>
  [preview.title !== preview.name && preview.title, preview.description, url].filter(Boolean).join("\n\n");
