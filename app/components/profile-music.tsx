import { useEffect, useRef, useState } from "react";

import { dangerButton, FieldError, secondaryButton } from "~/components/admin-ui";
import { MUSIC_ACCEPT, MUSIC_MAX_BYTES, musicUrl } from "~/lib/profile-music";

/** A speaker with sound waves while the song plays, or with an x while it's off. */
function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
      {on ? <path d="M15 9a4.2 4.2 0 0 1 0 6M18 6a8.5 8.5 0 0 1 0 12" /> : <path d="m16 9.5 5 5m0-5-5 5" />}
    </svg>
  );
}

/**
 * Plays a profile's song once when the profile opens, with one button to stop or start it.
 * Browsers block sound until the viewer has clicked something on the site, such as when a profile
 * opens from a pasted link. The button then shows the x, and clicking it starts the song. Give it
 * the profile's id as its `key`, so moving to another profile starts over.
 */
export function ProfileMusicButton({ musicKey, className = "" }: { musicKey: string; className?: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  // A blocked or interrupted start isn't an error: the button stays on the x.
  const play = () => void audio.current?.play().catch(() => {});

  useEffect(() => {
    const element = audio.current;
    play();
    return () => element?.pause();
  }, []);

  if (broken) return null;
  const label = playing ? "Mute music" : "Play music";
  return (
    <div className={className}>
      <audio
        ref={audio}
        src={musicUrl(musicKey)}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setBroken(true)}
      />
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => (playing ? audio.current?.pause() : play())}
        className="grid size-11 cursor-pointer place-items-center rounded-full border border-brand-9db5b9 bg-white text-brand-15383f hover:bg-brand-e1eef0 dark:border-brand-3a5359 dark:bg-brand-12201f dark:text-brand-e3eef0 dark:hover:bg-brand-1c3238"
      >
        <SpeakerIcon on={playing} />
      </button>
    </div>
  );
}

/**
 * The editor's song picker. It uploads straight away and posts the stored song's key in a hidden
 * `musicKey` field; the form's own Save keeps or discards the change.
 */
export function ProfileMusicField({ initialKey, error }: { initialKey: string | null; error?: string }) {
  const [key, setKey] = useState(initialKey ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Saving mid-upload would save the profile without the new song, so the form waits for it. The
  // listener runs before React Router's own submit handler, which skips a prevented submit.
  useEffect(() => {
    const form = input.current?.form;
    if (!form || !busy) return;
    const hold = (event: SubmitEvent) => {
      event.preventDefault();
      setProblem("Wait for the song to finish uploading, then save.");
    };
    form.addEventListener("submit", hold);
    return () => form.removeEventListener("submit", hold);
  }, [busy]);

  async function upload(file: File) {
    if (file.size > MUSIC_MAX_BYTES) {
      setProblem("Songs can be up to 10 MB. Try a shorter or smaller file, such as an MP3.");
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/members/music", { method: "POST", body });
      const result = (await response.json().catch(() => null)) as { key?: string; error?: string } | null;
      if (!response.ok || !result?.key) throw new Error(result?.error ?? "The upload didn't work. Try again.");
      setKey(result.key);
      setProblem(null);
    } catch (failure) {
      setProblem((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <input type="hidden" name="musicKey" value={key} />
      {key && <audio key={key} controls preload="metadata" src={musicUrl(key)} aria-label="Your song" className="mb-3 w-full max-w-md" />}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className={secondaryButton} aria-describedby="music-help">
          {key ? "Change song" : "Upload a song"}
        </button>
        {key && (
          <button type="button" disabled={busy} className={`${dangerButton} border border-current`}
            onClick={() => confirm("Remove this song? Save afterwards to make it final.") && setKey("")}>
            Remove song
          </button>
        )}
      </div>
      {busy && <p role="status" className="mt-2 text-sm">Uploading…</p>}
      {problem && <p role="alert" className="mt-2 text-sm font-medium text-[#B3261E] dark:text-[#F2B8B5]">{problem}</p>}
      <FieldError id="musicKey-error" message={error} />
      <input
        ref={input}
        type="file"
        accept={MUSIC_ACCEPT}
        aria-label="Song file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
    </div>
  );
}
