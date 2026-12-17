import { useEffect, useRef, useState } from "react";
import { Form, useNavigation } from "react-router";

import { inputClass as input } from "~/components/admin-ui";

/**
 * End this series (LIM-2a): asks for the series' last date, then removes the dates after it that
 * haven't started, with their RSVPs, and stops a series with no end date from adding more. Posts
 * `intent=endSeries` to the page's own action.
 */
export function EndSeries({ defaultDate, openEnded }: { defaultDate: string; openEnded: boolean }) {
  const [open, setOpen] = useState(false);
  const busy = useNavigation().state !== "idle";
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  return (
    <>
      <button
        type="button" onClick={() => setOpen(true)}
        className="mt-3 rounded-lg border border-[#B3261E] px-4 py-2 text-sm font-semibold text-[#B3261E] dark:border-[#F2B8B5] dark:text-[#F2B8B5]"
      >
        End this series
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="end-series-title"
        aria-describedby="end-series-body"
        className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-lg p-6 backdrop:bg-black/50 dark:bg-brand-12201f dark:text-brand-e3eef0"
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
      >
        <Form method="post">
          <h2 id="end-series-title" className="text-lg font-semibold">End this series?</h2>
          <div id="end-series-body" className="mt-2 grid gap-2">
            <p>
              Every date after the one you choose is deleted, with its RSVPs. Anyone with a place gets a cancellation from Google Calendar.
              {openEnded && " No more dates will be added."} You can't undo this.
            </p>
          </div>
          <label htmlFor="end-series-date" className="mt-4 block font-medium">Last date to keep</label>
          <input id="end-series-date" name="lastDate" type="date" required defaultValue={defaultDate} className={`mt-1 sm:max-w-60 ${input}`} />
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="submit" name="intent" value="endSeries" disabled={busy}
              className="rounded-lg bg-[#B3261E] px-5 py-2.5 font-semibold text-white disabled:opacity-60"
            >
              End the series
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-brand-15383f px-5 py-2.5 font-semibold dark:border-brand-8cc7d3">
              Keep it going
            </button>
          </div>
        </Form>
      </dialog>
    </>
  );
}
