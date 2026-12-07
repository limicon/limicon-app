import { useEffect, useId, useState } from "react";

import { inputClass, primaryButton, secondaryButton } from "~/components/admin-ui";
import { usePopover } from "~/components/use-popover";

/**
 * Share: a pop-up with the members' page for a form, to copy, email or send another way. The
 * link opens only for people who can sign in to the Members area.
 */
export function ShareFormButton({ title, path }: { title: string; path: string }) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const id = useId();
  // The site's own address is known only in the browser, which may be a test copy.
  const [url, setUrl] = useState(path);
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setUrl(new URL(path, window.location.origin).href);
    setCanShare(typeof navigator.share === "function");
  }, [path]);
  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  const subject = `Limicon: ${title}`;
  const body = `Here's the ${title} form in the Limicon Members area:\n\n${url}\n\nSign in with the email address you registered with.`;
  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => setOpen(!open)}
        className={`${secondaryButton} py-2`}
      >
        Share
      </button>
      {open && (
        <div
          id={`${id}-panel`}
          role="group"
          aria-label={`Share the ${title} form`}
          className="absolute right-0 z-20 mt-2 grid w-80 max-w-[calc(100vw-2rem)] gap-3 rounded-lg border border-[#C9DADC] bg-white p-4 text-[#15383F] shadow-lg dark:border-[#24363B] dark:bg-[#12201F] dark:text-[#E3EEF0]"
        >
          <label htmlFor={`${id}-url`} className="text-sm font-medium">Link to the {title} form</label>
          <input id={`${id}-url`} readOnly value={url} onFocus={(event) => event.currentTarget.select()} className={`${inputClass} text-sm`} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => {})}
              className={primaryButton}
            >
              {copied ? "✓ Copied" : "Copy link"}
            </button>
            <a href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`} className={`${secondaryButton} py-2`}>
              Email
            </a>
            {canShare && (
              <button
                type="button"
                onClick={() => navigator.share({ title: subject, url }).catch(() => {})}
                className={`${secondaryButton} py-2`}
              >
                More…
              </button>
            )}
          </div>
          <p className="text-xs opacity-80">Only people who can sign in to the Members area can open it.</p>
        </div>
      )}
    </div>
  );
}
