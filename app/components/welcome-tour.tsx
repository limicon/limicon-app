import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { fillIn, ORIGINAL_WORDING, type RegistrationWording } from "~/lib/registration-wording";
import { TOUR_STOPS } from "~/lib/tour-stops";

type Box = { left: number; top: number; width: number; height: number };

/** The first of `names` on screen, scrolled into view if it's in the page but off it. */
function findSpot(names: string[] | undefined): Box | null {
  for (const name of names ?? []) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
      let box = el.getBoundingClientRect();
      if (!box.width || !box.height || el.closest("details:not([open])")) continue;
      if (box.bottom < 0 || box.top > window.innerHeight) {
        el.scrollIntoView({ block: "center", behavior: "instant" });
        box = el.getBoundingClientRect();
      }
      // A box taller than the window, such as the dashboard, is lit only where it shows.
      const top = Math.max(box.top, 8);
      const bottom = Math.min(box.bottom, window.innerHeight - 8);
      return { left: box.left, top, width: box.width, height: Math.max(bottom - top, 24) };
    }
  }
  return null;
}

/**
 * The welcome tour. Each stop lights up the part of the page it describes and dims the rest,
 * with its card at the bottom, at the top when the part is low on the page, or beside a tall part. `onStop` hears
 * each move so it can be saved. `onEnd` hears that it's skipped, with Skip the tour or Escape;
 * `onFinish` that the last stop's See who's here was chosen.
 */
export function WelcomeTour({ wording = ORIGINAL_WORDING, start = 0, onStop, onEnd, onFinish }: { wording?: RegistrationWording; start?: number; onStop?: (stop: number) => void; onEnd: () => void; onFinish: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const last = TOUR_STOPS.length - 1;
  const [at, setAt] = useState(() => Math.min(Math.max(start, 0), last));
  const [spot, setSpot] = useState<Box | null>(null);
  const finishing = useRef(false);
  const stop = TOUR_STOPS[at]!;

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const measure = useCallback(() => setSpot(findSpot(TOUR_STOPS[at]!.at)), [at]);
  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  // Each stop's heading takes the focus, so screen readers read the new stop.
  useEffect(() => heading.current?.focus(), [at]);

  function go(to: number) {
    setAt(to);
    onStop?.(to);
  }

  // A tall part, such as the dashboard, gets the card beside it when there's room; others above or below.
  const tall = spot !== null && spot.height > window.innerHeight * 0.5;
  const side = !tall || !spot ? null : spot.left > window.innerWidth / 2 ? "left" : spot.left + spot.width < window.innerWidth / 2 ? "right" : null;
  const low = spot !== null && side === null && spot.top + spot.height / 2 > window.innerHeight * 0.55;
  const pad = 8;
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={() => (finishing.current ? onFinish() : onEnd())}
      className={`mem-tour${spot ? "" : " mem-tour-bare"}${low ? " mem-tour-top" : ""}${side ? ` mem-tour-${side}` : ""}`}
    >
      {spot && (
        <div
          className="mem-tour-ring"
          aria-hidden="true"
          style={{ left: spot.left - pad, top: spot.top - pad, width: spot.width + pad * 2, height: spot.height + pad * 2 }}
        />
      )}
      <div className="mem-tour-card">
        <p className="mem-tour-step">{at + 1} of {TOUR_STOPS.length}</p>
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>{wording[`tour.${stop.id}.title`]}</h2>
        <p id={`${id}-text`}>{wording[`tour.${stop.id}.text`]}</p>
        <div className="mem-tour-row">
          {at > 0 && <button type="button" onClick={() => go(at - 1)} className="mem-tour-btn">Back</button>}
          {at < last ? (
            <button type="button" onClick={() => go(at + 1)} className="mem-tour-btn mem-tour-gold">Next</button>
          ) : (
            <button
              type="button"
              onClick={() => {
                finishing.current = true;
                dialog.current?.close();
              }}
              className="mem-tour-btn mem-tour-gold"
            >
              {wording["tour.finish"]}
            </button>
          )}
          {at < last && <button type="button" onClick={() => dialog.current?.close()} className="mem-tour-skip">Skip the tour</button>}
        </div>
      </div>
    </dialog>
  );
}

/**
 * Before the welcome tour, right after choosing an experience: "Dreamy it is!" and whether
 * they'd like the tour. No thanks goes straight to who's here, as the tour's end does.
 */
export function TourAsk({ wording = ORIGINAL_WORDING, name, onYes, onNo }: { wording?: RegistrationWording; name: string; onYes: () => void; onNo: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const yes = useRef(false);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={() => (yes.current ? onYes() : onNo())}
      className="mem-tour mem-tour-bare mem-tour-center"
    >
      <div className="mem-tour-card">
        <h2 id={`${id}-title`}>{fillIn(wording["tour.ask.title"]!, { experience: name })}</h2>
        <p id={`${id}-text`}>{wording["tour.ask.text"]}</p>
        <div className="mem-tour-row">
          <button
            type="button"
            autoFocus
            className="mem-tour-btn mem-tour-gold"
            onClick={() => {
              yes.current = true;
              dialog.current?.close();
            }}
          >
            {wording["tour.ask.yes"]}
          </button>
          <button type="button" className="mem-tour-btn" onClick={() => dialog.current?.close()}>{wording["tour.ask.no"]}</button>
        </div>
      </div>
    </dialog>
  );
}
