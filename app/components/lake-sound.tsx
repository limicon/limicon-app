import { useEffect, useRef, useState } from "react";

import { chooseSound, holdSound, maySound, recordingOf, soundChoice, volumeHere } from "~/components/site-sound";
import { LAKE_SOUND } from "~/lib/dock";
import { nextSoundChoice, type SoundChoice } from "~/lib/site-sound";

/** Plays the lake, looping without a gap, until `stop`. It fades in and out. */
function playLake(): { loaded: Promise<void>; stop: () => void } {
  const held = holdSound();
  if (!held) return { loaded: Promise.reject(new Error("No sound in this browser")), stop() {} };
  const { context, release } = held;
  const volume = context.createGain();
  volume.gain.value = 0;
  volume.connect(context.destination);
  let source: AudioBufferSourceNode | null = null;
  let stopped = false;
  const fadeTo = (value: number, seconds: number) => {
    const now = context.currentTime;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setValueAtTime(volume.gain.value, now);
    volume.gain.linearRampToValueAtTime(value, now + seconds);
  };
  return {
    loaded: recordingOf(context, LAKE_SOUND.src).then((buffer) => {
      if (stopped) return;
      source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = LAKE_SOUND.start;
      source.loopEnd = LAKE_SOUND.end;
      source.connect(volume);
      source.start(0, LAKE_SOUND.start);
      fadeTo(volumeHere(LAKE_SOUND.volume), 1.5);
    }),
    stop() {
      stopped = true;
      fadeTo(0, 0.6);
      setTimeout(() => {
        source?.stop();
        volume.disconnect();
        release();
      }, 700);
    },
  };
}

const LABELS: Record<SoundChoice, string> = {
  clicks: "Play the lake's sound",
  lake: "Turn all sound off",
  off: "Turn the sound on",
};

/**
 * The speaker on the lake. Bottles and the dive make soft sounds from the start; the first click adds
 * the lake, the next silences everything, and the choice is remembered. It shows waves while the lake
 * plays, and a cross only when nothing will make a sound.
 */
export function LakeSoundButton({ className = "" }: { className?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const lake = useRef<ReturnType<typeof playLake> | null>(null);
  // Someone who chose the lake last time still sees the plain speaker until the browser lets it play.
  const [showing, setShowing] = useState<SoundChoice>("clicks");

  const stop = () => {
    lake.current?.stop();
    lake.current = null;
  };
  const start = () => {
    if (lake.current) return;
    setShowing("lake");
    const started = (lake.current = playLake());
    started.loaded.catch(() => {
      if (lake.current !== started) return;
      stop();
      chooseSound("clicks");
      setShowing("clicks");
    });
  };

  useEffect(() => {
    const choice = soundChoice();
    if (choice === "off") setShowing("off");
    if (choice !== "lake") return stop;
    if (maySound()) {
      start();
      return stop;
    }
    // Their first click or key anywhere starts it, except on the button, whose own click does.
    const onFirst = (event: Event) => {
      if (button.current?.contains(event.target as Node)) return;
      forget();
      start();
    };
    const forget = () => ["click", "keydown"].forEach((name) => removeEventListener(name, onFirst, true));
    ["click", "keydown"].forEach((name) => addEventListener(name, onFirst, true));
    return () => {
      forget();
      stop();
    };
  }, []);

  const toggle = () => {
    const next = nextSoundChoice(showing);
    chooseSound(next);
    if (next === "lake") return start();
    stop();
    setShowing(next);
  };

  return (
    <button
      ref={button}
      type="button"
      aria-label={LABELS[showing]}
      title={LABELS[showing]}
      data-no-light
      onClick={toggle}
      className={`flex size-11 items-center justify-center rounded-lg border border-white/40 bg-black/55 text-white shadow-lg backdrop-blur-sm hover:bg-black/75 ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" />
        {showing === "lake" && <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" />}
        {showing === "off" && <path d="m16 9.5 5 5m0-5-5 5" />}
      </svg>
    </button>
  );
}
