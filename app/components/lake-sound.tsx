import { useEffect, useRef, useState } from "react";

import { LAKE_SOUND } from "~/lib/dock";

/** The lake's sound, looping without a gap, fading in and out. */
function lakeSound() {
  const context = new AudioContext();
  const volume = context.createGain();
  volume.gain.value = 0;
  volume.connect(context.destination);
  let wanted = true;
  const fadeTo = (value: number, seconds: number) => {
    const now = context.currentTime;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setValueAtTime(volume.gain.value, now);
    volume.gain.linearRampToValueAtTime(value, now + seconds);
  };
  // Quiet while the visitor is in another tab.
  const onVisibility = () => void (document.hidden ? context.suspend() : context.resume());
  document.addEventListener("visibilitychange", onVisibility);
  const loaded = (async () => {
    const response = await fetch(LAKE_SOUND.src);
    if (!response.ok) throw new Error(`The lake's sound: ${response.status}`);
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(await response.arrayBuffer());
    source.loop = true;
    source.loopStart = LAKE_SOUND.start;
    source.loopEnd = LAKE_SOUND.end;
    source.connect(volume);
    source.start(0, LAKE_SOUND.start);
    if (wanted) fadeTo(LAKE_SOUND.volume, 1.5);
  })();
  return {
    loaded,
    play(on: boolean) {
      wanted = on;
      fadeTo(on ? LAKE_SOUND.volume : 0, on ? 1.5 : 0.6);
    },
    stop() {
      document.removeEventListener("visibilitychange", onVisibility);
      fadeTo(0, 0.6);
      setTimeout(() => void context.close(), 700);
    },
  };
}

/**
 * Turns the lake's sound on and off. It starts off, since browsers keep pages silent until the
 * visitor clicks, and nothing downloads until then.
 */
export function LakeSoundButton({ className = "" }: { className?: string }) {
  const sound = useRef<ReturnType<typeof lakeSound> | null>(null);
  const [on, setOn] = useState(false);
  useEffect(
    () => () => {
      sound.current?.stop();
      sound.current = null;
    },
    [],
  );
  const toggle = () => {
    const next = !on;
    setOn(next);
    if (sound.current) return sound.current.play(next);
    const started = (sound.current = lakeSound());
    started.loaded.catch(() => {
      if (sound.current !== started) return;
      started.stop();
      sound.current = null;
      setOn(false);
    });
  };
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label="Lake sounds"
      title={on ? "Turn the sound off" : "Turn the sound on"}
      data-no-light
      onClick={toggle}
      className={`flex size-11 items-center justify-center rounded-lg border border-white/40 bg-black/55 text-white shadow-lg backdrop-blur-sm hover:bg-black/75 ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" />
        {on ? <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" /> : <path d="m16 9.5 5 5m0-5-5 5" />}
      </svg>
    </button>
  );
}
