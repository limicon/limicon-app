import type { LakeVideo } from "~/lib/dock";

/** How long the moving lake takes to fade in over the still photo, in seconds. */
const FADE = 1.5;
/** How far the still photo's sides reach into the video as they fade out, in the photo's pixels. */
const BLEND = 60;

/**
 * The home page's lake, moving: a short silent video, made from the photo, that loops over it.
 * It's drawn into two pictures the photo's size, `lit` as the video is and `dim` as the night rests
 * on it, which the scene draws in place of the photo's own. `update` says whether they're ready:
 * the photo stands in until then, or for good if the video can't load or play.
 *
 * The whole video is downloaded before it plays, rather than linked to, because Safari only
 * plays linked videos from servers that send files in parts, which Cloudflare's static assets don't.
 *
 * Safari starts no video by itself in Low Power Mode, on phones and Macs alike, so a refused one
 * starts with the visitor's first tap, click or key.
 */
export function lakeVideo(spec: LakeVideo, photo: { w: number; h: number }, [brightness, saturate]: readonly [number, number]) {
  const canvas = () => Object.assign(document.createElement("canvas"), { width: photo.w, height: photo.h });
  const lit = canvas();
  const dim = canvas();
  const l = lit.getContext("2d")!;
  const d = dim.getContext("2d")!;
  const video = document.createElement("video");
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  const stopped = new AbortController();
  let url = "";
  const play = () => {
    if (url && video.paused) video.play().catch(() => {});
  };
  // Each does nothing while it's already playing. Browsers may also pause it in a hidden tab.
  const listen = { capture: true, signal: stopped.signal };
  for (const name of ["touchend", "click", "keydown"]) addEventListener(name, play, listen);
  document.addEventListener("visibilitychange", () => document.hidden || play(), listen);
  void (async () => {
    try {
      const response = await fetch(spec.src, { signal: stopped.signal });
      if (!response.ok) return;
      const blob = await response.blob();
      if (stopped.signal.aborted) return;
      video.src = url = URL.createObjectURL(blob);
      play();
    } catch {
      // The photo stays.
    }
  })();

  // The still photo's sides, fading out where the video begins.
  let sides: HTMLCanvasElement | null = null;
  const photoSides = (still: CanvasImageSource) => {
    const strips = canvas();
    const s = strips.getContext("2d")!;
    const [from, to] = [Math.ceil(spec.x) + 2, Math.floor(spec.x + spec.w) - 2];
    const fade = s.createLinearGradient(0, 0, photo.w, 0);
    fade.addColorStop(from / photo.w, "#000");
    fade.addColorStop((from + BLEND) / photo.w, "transparent");
    fade.addColorStop((to - BLEND) / photo.w, "transparent");
    fade.addColorStop(to / photo.w, "#000");
    s.fillStyle = fade;
    s.fillRect(0, 0, photo.w, photo.h);
    s.globalCompositeOperation = "source-in";
    s.drawImage(still, 0, 0, photo.w, photo.h);
    return strips;
  };

  // The video stops short of the photo's sides, which `spec.sides` says how to fill. Mirrored
  // strips come from the picture just drawn: each copy out of a video is slow.
  const drawVideo = (still: CanvasImageSource) => {
    const { x, y, w, h } = spec;
    l.drawImage(video, x, y, w, h);
    if (spec.sides === "photo") {
      l.drawImage((sides ??= photoSides(still)), 0, 0);
      return;
    }
    const mirror = (from: number, to: number, width: number) => {
      if (width <= 0) return;
      l.save();
      l.translate(to + width, 0);
      l.scale(-1, 1);
      l.drawImage(lit, from, y, width, h, 0, y, width, h);
      l.restore();
    };
    const left = Math.ceil(x);
    const right = Math.floor(x + w);
    mirror(left, 0, left);
    mirror(right - (photo.w - right), right, photo.w - right);
  };

  // Whether the video has moved on since it was last drawn: it has fewer frames than the screen.
  // Older browsers can't say, so there it's drawn every time.
  const tells = "requestVideoFrameCallback" in video;
  let fresh = true;
  const onFrame = () => {
    fresh = true;
    video.requestVideoFrameCallback(onFrame);
  };
  if (tells) video.requestVideoFrameCallback(onFrame);

  let shown = false;
  let fade = 0;
  return {
    lit,
    dim,
    /** Brings both pictures up to the video's current frame. `dt` is the seconds since the last call. */
    update(still: CanvasImageSource, stillDim: CanvasImageSource, dt: number): boolean {
      if (video.readyState < 2) return shown;
      if (shown && !fresh && fade === 1) return true;
      shown = true;
      fresh = !tells;
      fade = Math.min(1, fade + dt / FADE);
      l.globalAlpha = 1;
      if (fade < 1) l.drawImage(still, 0, 0);
      l.globalAlpha = fade;
      drawVideo(still);
      // As tintPixels dims the photo, but cheap enough for every frame: some gray, then some black.
      d.globalAlpha = 1;
      d.drawImage(lit, 0, 0);
      d.globalCompositeOperation = "saturation";
      d.globalAlpha = 1 - saturate;
      d.fillStyle = "#808080";
      d.fillRect(0, 0, photo.w, photo.h);
      d.globalCompositeOperation = "source-over";
      d.globalAlpha = 1 - brightness;
      d.fillStyle = "#000";
      d.fillRect(0, 0, photo.w, photo.h);
      if (fade < 1) {
        d.globalAlpha = 1 - fade;
        d.drawImage(stillDim, 0, 0);
      }
      return true;
    },
    stop() {
      stopped.abort();
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (url) URL.revokeObjectURL(url);
    },
  };
}
