import { useEffect, useId, useRef, useState } from "react";
import { useFetcher } from "react-router";

import { ShareLink, SharePreviewCard, shareEmail } from "~/components/share-link";
import type { loader } from "~/routes/api/share";

const SHARE_EVENT = "lc-share";

/** Opens the Share Limicon pop-up, on any page of the public site or the Members area. */
export const openShare = () => dispatchEvent(new Event(SHARE_EVENT));

/**
 * Share Limicon: the home page's link for anyone to send to a friend, and the card apps make of it.
 * Each layout has one, outside its menus, which close when one of their buttons is used. The
 * card's words load the first time it opens, so pages don't carry them.
 */
export function ShareLimicon() {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { load, data } = useFetcher<typeof loader>();
  // Copy link says so afresh each time it's opened.
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    const open = () => {
      if (!dialog.current || dialog.current.open) return;
      void load("/api/share");
      setOpened((n) => n + 1);
      dialog.current.showModal();
    };
    addEventListener(SHARE_EVENT, open);
    return () => removeEventListener(SHARE_EVENT, open);
  }, [load]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      data-no-light
      // A click on the backdrop lands on the dialog itself: close it.
      onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
      className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-lg bg-white p-0 text-left text-base text-brand-15383f [text-shadow:none] backdrop:bg-black/60 dark:bg-brand-12201f dark:text-brand-e3eef0"
    >
      <div className="grid gap-3 p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id={id} className="text-xl font-semibold">Share Limicon with a friend</h2>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-lg text-2xl leading-none hover:bg-brand-15383f/10 dark:hover:bg-white/10">
            ×
          </button>
        </div>
        {data && <SharePreviewCard preview={data} />}
        <ShareLink key={opened} path="/" label="Link to Limicon's website" subject={data?.name ?? "Limicon"} body={data ? shareEmail(data) : (url) => url} />
      </div>
    </dialog>
  );
}
