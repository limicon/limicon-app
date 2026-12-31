/**
 * The public site's one place for sound: the visitor's choice (lib/site-sound.ts), and playing within
 * it. It outlives the page's components, so the dive's plunge carries on as registration opens.
 */
import { BOTTLE_SOUND, DIVE_SOUND, HANDHELD, HANDHELD_VOLUME } from "~/lib/dock";
import { SWIM_SOUND } from "~/lib/tunnel";
import { readSoundChoice, SOUND_KEY, type SoundChoice } from "~/lib/site-sound";

/** The choice for this visit, for browsers that keep nothing. */
let chosen: SoundChoice | null = null;

export function soundChoice(): SoundChoice {
  try {
    return readSoundChoice(chosen ?? localStorage.getItem(SOUND_KEY));
  } catch {
    return chosen ?? "clicks";
  }
}

export function chooseSound(choice: SoundChoice) {
  chosen = choice;
  try {
    localStorage.setItem(SOUND_KEY, choice);
  } catch {
    // Private windows may refuse: the choice lasts for this visit.
  }
  if (player) player.effects.gain.setTargetAtTime(choice === "off" ? 0 : 1, player.context.currentTime, 0.05);
}

type Player = { context: AudioContext; effects: GainNode };
let player: Player | null = null;
let holds = 0;

const resume = () => void player?.context.resume().catch(() => {});
const suspend = () => void player?.context.suspend().catch(() => {});

function getPlayer(): Player | null {
  if (player) return player;
  if (typeof AudioContext === "undefined") return null;
  const context = new AudioContext();
  const effects = context.createGain();
  effects.gain.value = soundChoice() === "off" ? 0 : 1;
  effects.connect(context.destination);
  // Quiet while the visitor is in another tab.
  document.addEventListener("visibilitychange", () => (document.hidden || holds === 0 ? suspend() : resume()));
  return (player = { context, effects });
}

/** Keeps sound running until the returned function is called. It rests once nobody holds it, to save the visitor's battery. */
export function holdSound(): { context: AudioContext; release: () => void } | null {
  const held = getPlayer();
  if (!held) return null;
  holds += 1;
  resume();
  let released = false;
  return {
    context: held.context,
    release() {
      if (released) return;
      released = true;
      holds -= 1;
      if (holds === 0) suspend();
    },
  };
}

/** Whether the browser lets this page make sound: only once the visitor has clicked or typed on it. */
export const maySound = () => navigator.userActivation?.hasBeenActive ?? true;

/** A sound's volume on this screen: phones play everything quieter. */
export const volumeHere = (volume: number) => (matchMedia(HANDHELD).matches ? volume * HANDHELD_VOLUME : volume);

/** Readies sound during a click whose own sound comes a moment later, which is the only time some browsers allow it. */
export function wakeSound() {
  if (soundChoice() === "off") return;
  const held = holdSound();
  if (held) setTimeout(held.release, 3000);
}

const files = new Map<string, Promise<ArrayBuffer>>();
const recordings = new Map<string, Promise<AudioBuffer>>();

/** Downloads a recording, once. One that fails is tried again the next time it's wanted. */
function fileOf(src: string): Promise<ArrayBuffer> {
  let file = files.get(src);
  if (!file) {
    file = fetch(src).then((response) => {
      if (!response.ok) throw new Error(`${src}: ${response.status}`);
      return response.arrayBuffer();
    });
    files.set(src, file);
    file.catch(() => files.delete(src));
  }
  return file;
}

/** A recording ready to play. */
export function recordingOf(context: AudioContext, src: string): Promise<AudioBuffer> {
  let recording = recordings.get(src);
  if (!recording) {
    // Decoding empties what it's given, so it gets a copy.
    recording = fileOf(src).then((file) => context.decodeAudioData(file.slice(0)));
    recordings.set(src, recording);
    recording.catch(() => recordings.delete(src));
  }
  return recording;
}

/** Downloads the bottle's and the dive's sounds ahead of the click, unless the visitor wants silence. */
export function readyEffects() {
  if (soundChoice() === "off") return;
  for (const { src } of [BOTTLE_SOUND, DIVE_SOUND]) fileOf(src).catch(() => {});
}

/** Downloads the sound of swimming through the cave ahead of the first step, unless the visitor wants silence. */
export function readySwim() {
  if (soundChoice() !== "off") fileOf(SWIM_SOUND.src).catch(() => {});
}

/** How late a sound may start and still belong to what it's for, in seconds. */
const LATE = 0.3;

/** Plays a recording once, `wait` seconds from now, or not at all if it isn't ready in time. */
async function playEffect({ src, volume }: { src: string; volume: number }, wait = 0) {
  // Sound asked for before the browser allows it would hang about and play at the wrong moment.
  if (soundChoice() === "off" || !maySound()) return;
  const held = holdSound();
  if (!held) return;
  const { context, release } = held;
  const at = performance.now() + wait * 1000;
  try {
    const buffer = await recordingOf(context, src);
    const left = (at - performance.now()) / 1000;
    if (left < -LATE) return release();
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.value = volumeHere(volume);
    source.connect(gain).connect(player!.effects);
    source.onended = release;
    source.start(context.currentTime + Math.max(0, left));
  } catch {
    release();
  }
}

export const playBottle = () => playEffect(BOTTLE_SOUND);
/** Swimming on to the next step of registering. */
export const playSwim = () => playEffect(SWIM_SOUND);
/** `splash` is when the dive reaches the water, in seconds from now. */
export const playDive = (splash: number) => playEffect(DIVE_SOUND, Math.max(0, splash - DIVE_SOUND.splash));
