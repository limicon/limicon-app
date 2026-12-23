/**
 * Real bubbles rising to the surface, drawn from one transparent picture of them
 * (public/images/dock/bubbles.webp). Three copies of it rise at once, near ones bigger and faster
 * than far ones, each swaying a little its own way, so the picture never looks like one sheet.
 */
const SHEET = { src: "/images/dock/bubbles.webp", w: 1400, h: 788 } as const;
/** How far its copies overlap: its edges fade out over this much, so no bubble is cut off at a seam. */
const SEAM = 44;

/** Far to near: size, how fast it rises (screen heights a second), sway in pixels, and strength. */
const LAYERS = [
  { size: 0.62, speed: 0.3, sway: 5, alpha: 0.5, x: 0.13 },
  { size: 1, speed: 0.55, sway: 9, alpha: 0.85, x: 0.58 },
  { size: 1.75, speed: 0.95, sway: 16, alpha: 0.9, x: 0.34 },
] as const;

type Rush = { age: number; seconds: number; strength: number };

let sheetImage: HTMLImageElement | null = null;

/** Downloads the bubbles ahead of a dive. They're needed only once someone dives, so the page's own pictures go first. */
export function readyBubbles(): HTMLImageElement {
  if (!sheetImage) {
    sheetImage = new Image();
    sheetImage.fetchPriority = "low";
    sheetImage.src = SHEET.src;
  }
  return sheetImage;
}

export function risingBubbles() {
  const sheet = readyBubbles();
  let rushes: Rush[] = [];
  return {
    /** Sends up a rush of bubbles that thins out over `seconds`. `strength` is 0 to 1. */
    rise(seconds: number, strength: number) {
      rushes.push({ age: 0, seconds, strength });
    },
    /** Draws the bubbles over a screen `w` by `h`, `dt` seconds on. */
    draw(c: CanvasRenderingContext2D, w: number, h: number, dt: number) {
      if (!sheet.complete || !sheet.naturalWidth) return;
      for (const rush of rushes) rush.age += dt;
      rushes = rushes.filter((rush) => rush.age < rush.seconds);
      if (rushes.length === 0) return;
      c.save();
      for (const rush of rushes) {
        const fade = Math.min(1, rush.age / 0.3) * Math.min(1, (rush.seconds - rush.age) / (rush.seconds * 0.6));
        for (const layer of LAYERS) {
          const tw = Math.max(w * 0.8, h * 1.1, 700) * layer.size;
          const k = tw / SHEET.w;
          const th = SHEET.h * k;
          const [stepX, stepY] = [tw - SEAM * k, th - SEAM * k];
          const x0 = -layer.x * tw + Math.sin(rush.age * 1.7 + layer.x * 9) * layer.sway;
          // Rising: the picture moves up and repeats below itself.
          const up = (rush.age * layer.speed * h) % stepY;
          c.globalAlpha = rush.strength * fade * layer.alpha;
          for (let y = -up; y < h; y += stepY) {
            for (let x = x0; x < w; x += stepX) c.drawImage(sheet, x, y, tw, th);
          }
        }
      }
      c.restore();
    },
  };
}
