/**
 * What a visitor wants to hear on the home page, kept in their browser: `clicks`, where everyone
 * starts, is the bottles and the dive; `lake` adds the lake; `off` is silence.
 */
export type SoundChoice = "clicks" | "lake" | "off";

export const SOUND_KEY = "lc-sound";

export function readSoundChoice(saved: string | null): SoundChoice {
  return saved === "lake" || saved === "off" ? saved : "clicks";
}

/** What the speaker button changes to: it adds the lake, then silences everything, then brings it all back. */
export function nextSoundChoice(choice: SoundChoice): SoundChoice {
  return choice === "lake" ? "off" : "lake";
}
