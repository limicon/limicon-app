import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { ORIGINAL_WORDING, type RegistrationWording } from "~/lib/registration-wording";
import { EXPERIENCE_LABELS, EXPERIENCES, PHONE_QUERY, shownExperience, topExperience, type Experience } from "~/lib/experience";

/**
 * What the Members layout shares with its pages about the member's experience: the one they
 * chose (null until they do), a preview while the slider moves, and saving a choice.
 */
export type ExperienceControls = {
  chosen: Experience | null;
  /** Shows the look at a slider position, 0 Simple to 2 Immersive, or the chosen one again with null. */
  preview: (position: number | null) => void;
  /**
   * The slider position being previewed, or null. Previewing Immersive swaps the layout, which
   * mounts the picker afresh, so the new picker starts here rather than back at the chosen one.
   */
  previewing: number | null;
  choose: (experience: Experience) => void;
  /** Whether the page shows Immersive now, chosen or previewed: Members home is the doorways. */
  immersive: boolean;
};

export const ExperienceContext = createContext<ExperienceControls>({ chosen: null, preview: () => {}, previewing: null, choose: () => {}, immersive: false });
export const useExperience = () => useContext(ExperienceContext);

/** Whether the screen is a phone's (experience.ts → PHONE_QUERY), following it as the window changes. */
export function usePhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = matchMedia(PHONE_QUERY);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

/** Saves the member's choice without reloading the page's data. */
export function saveExperience(experience: Experience) {
  const body = new FormData();
  body.set("experience", experience);
  return fetch("/members/experience", { method: "POST", body, keepalive: true }).catch(() => null);
}

/**
 * "How would you like to experience the site?": a slider like a zoom bar from Simple through
 * Dreamy to Immersive (only to Dreamy on phones), between a band at the top and one at the bottom so the Members area shows
 * through in the middle, changing as the slider moves. "Use this view" keeps it; the first time,
 * after "Welcome to Limicon", there's no way around choosing. Later, from the profile menu,
 * Escape or Cancel goes back to the chosen one.
 */
export function ExperiencePicker({ first, wording = ORIGINAL_WORDING, onClose }: { first: boolean; wording?: RegistrationWording; onClose: () => void }) {
  const { chosen, preview, previewing, choose } = useExperience();
  const phone = usePhone();
  const top = topExperience(phone);
  const [index, setIndex] = useState(() => previewing ?? shownExperience(chosen ?? "dreamy", false));
  // A phone's slider ends at Dreamy.
  useEffect(() => setIndex((i) => Math.min(i, top)), [top]);
  const [shown, setShown] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const experience = EXPERIENCES[index]!;

  useEffect(() => {
    track.current?.focus({ preventScroll: true });
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => preview(index), [index, preview]);

  const cancel = () => {
    preview(null);
    onClose();
  };
  const use = () => {
    choose(experience);
    preview(null);
    onClose();
  };
  const moveTo = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (box) setIndex(Math.round(Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * top));
  };
  const onKey = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (step) setIndex((i) => Math.min(top, Math.max(0, i + step)));
    else if (event.key === "Home") setIndex(0);
    else if (event.key === "End") setIndex(top);
    else if (event.key === "Enter") use();
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="experience-title"
      className={`mem-picker ${shown ? "" : "mem-picker-out"}`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !first) cancel();
      }}
    >
      <div className="mem-band mem-band-top">
        <h1 id="experience-title">{first ? wording["welcome.title"] : "Change my experience"}</h1>
        <p>{first ? wording["welcome.question"] : ORIGINAL_WORDING["welcome.question"]}</p>
      </div>
      <div className="mem-band mem-band-bottom">
        <div className="mem-row">
          <button type="button" className="mem-end" aria-label="Simple" onClick={() => setIndex(0)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></svg>
            <span>Simple</span>
          </button>
          <div
            ref={track}
            className="mem-track"
            role="slider"
            tabIndex={0}
            aria-label={`How you experience the site, from Simple to ${EXPERIENCE_LABELS[EXPERIENCES[top]!].name}`}
            aria-valuemin={0}
            aria-valuemax={top}
            aria-valuenow={index}
            aria-valuetext={EXPERIENCE_LABELS[experience].name}
            onKeyDown={onKey}
            onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
              dragging.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              moveTo(event.clientX);
            }}
            onPointerMove={(event) => dragging.current && moveTo(event.clientX)}
            onPointerUp={() => (dragging.current = false)}
            onPointerCancel={() => (dragging.current = false)}
          >
            <i style={{ left: "0%" }} />
            {!phone && <i className="mem-mid" style={{ left: "50%" }} />}
            <i style={{ left: "100%" }} />
            <span className="mem-knob" style={{ left: `${(Math.min(index, top) / top) * 100}%` }} />
          </div>
          <button type="button" className="mem-end mem-end-r" aria-label={EXPERIENCE_LABELS[EXPERIENCES[top]!].name} onClick={() => setIndex(top)}>
            <span>{EXPERIENCE_LABELS[EXPERIENCES[top]!].name}</span>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10 2c.5 4.2 2 6.2 6.5 8.4-4.5 2.2-6 4.2-6.5 8.4-.5-4.2-2-6.2-6.5-8.4C8 8.2 9.5 6.2 10 2zM18.5 13c.2 1.9.9 2.8 3 3.8-2.1 1-2.8 1.9-3 3.8-.2-1.9-.9-2.8-3-3.8 2.1-1 2.8-1.9 3-3.8z" /></svg>
          </button>
        </div>
        <div className="mem-foot">
          <p className="mem-name" aria-live="polite">
            <b>{EXPERIENCE_LABELS[experience].name}</b>
            <span>{EXPERIENCE_LABELS[experience].note}</span>
          </p>
          <button type="button" className="mem-use" onClick={use}>Use this view</button>
          {!first && <button type="button" className="mem-cancel" onClick={cancel}>Cancel</button>}
        </div>
      </div>
    </div>
  );
}
