import { useId } from "react";

import { secondaryButton } from "~/components/admin-ui";
import { ShareLink, SharePreviewCard, shareEmail } from "~/components/share-link";
import { usePopover } from "~/components/use-popover";
import type { SharePreview } from "~/lib/share-preview";

/**
 * Share: a pop-up with a page's link, to copy, email or send another way. A form's link, or a
 * members' page's, opens only for people who can sign in to the Members area; the contact form's, a policy's and the event's are on the public site.
 * With `preview`, it shows the card apps make of the link.
 */
export function ShareFormButton({ title, path, kind = "form", preview }: { title: string; path: string; kind?: "form" | "members" | "contact" | "policy" | "event"; preview?: SharePreview }) {
  const { open, setOpen, box, button } = usePopover<HTMLDivElement>();
  const id = useId();

  const subject = kind === "event" ? title : `Limicon: ${title}`;
  const name = kind === "form" || kind === "contact" ? `the ${title} form` : title;
  const body = (url: string) =>
    kind === "form" || kind === "members"
      ? `Here's ${name} in the Limicon Members area:\n\n${url}\n\nSign in with the email address you registered with.`
      : preview
        ? shareEmail(preview)(url)
        : kind === "contact"
          ? `Write to Limicon's Organizing Team here:\n\n${url}`
          : `Here's Limicon's ${title}:\n\n${url}`;
  return (
    // The event's Share sits left of the middle on a phone, so its pop-up spans the event's box there.
    <div ref={box} className={kind === "event" ? "sm:relative" : "relative"}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-label={kind === "event" ? `Share ${title}` : undefined}
        onClick={() => setOpen(!open)}
        className={kind === "event" ? secondaryButton : `${secondaryButton} py-2`}
      >
        Share
      </button>
      {open && (
        <div
          id={`${id}-panel`}
          role="group"
          aria-label={`Share ${name}`}
          className={`${kind === "event" ? "max-sm:inset-x-0 sm:w-80" : "w-80 max-w-[calc(100vw-2rem)]"} absolute right-0 z-20 mt-2 grid gap-3 rounded-lg border border-brand-c9dadc bg-white p-4 text-brand-15383f shadow-lg dark:border-brand-24363b dark:bg-brand-12201f dark:text-brand-e3eef0`}
        >
          {preview && <SharePreviewCard preview={preview} />}
          <ShareLink path={path} label={`Link to ${name}`} subject={subject} body={body} />
          <p className="text-xs opacity-80">
            {kind === "form" || kind === "members" ? "Only people who can sign in to the Members area can open it." : "Anyone with the link can open it."}
            {preview && " Its headline, text and picture are the Teaser, About and Event image under Edit. An app that has shown the link before may keep the old card for a while."}
          </p>
        </div>
      )}
    </div>
  );
}
