import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { EditableLine, EditablePlain } from "~/components/edit-in-place";
import { LakeSoundButton } from "~/components/lake-sound";
import { lakeVideo } from "~/components/lake-video";
import { PaperScroll } from "~/components/paper-scroll";
import { PlainText } from "~/components/plain-text";
import { CanRegister } from "~/components/registration-closed";
import { readyBubbles } from "~/components/rising-bubbles";
import { playBottle, playDive, readyEffects } from "~/components/site-sound";
import { glow, light, sparkle } from "~/components/star-light";
import {
  BOTTLE,
  CAVE_KNOT,
  diveFrame,
  frameBetween,
  HANDHELD,
  homeFrame,
  knotPulse,
  lakeScene,
  onScreen,
  PAPER,
  SCROLL_PAPER,
  signFontRange,
  signHeight,
  signMode,
  signPlace,
  tintPixels,
  type Frame,
  type LakeScene,
  type LitSpot,
  type SignPlace,
} from "~/lib/dock";
import { takeEarlyDive } from "~/lib/early-dive";
import { REGISTER_PATH as REGISTER } from "~/lib/register-link";
import { CAVE_VIEW } from "~/lib/tunnel";
import { BOTTLE_MESSAGE_MAX, BOTTLE_TITLE_MAX, SIGN_MAX, type DockBottle, type Section } from "~/lib/site-pages";

type DockSection = Extract<Section, { type: "dock" }>;

/** The page editor's hold on the dock: its words change in place, and nothing dives. */
export type DockEditing = {
  onSign: (text: string) => void;
  onBottle: (index: number, patch: Partial<DockBottle>) => void;
};


/** Asks the dock on this page, if there is one, to dive in to register: the menu's Register sends it. */
export const DIVE_EVENT = "lc-dive";
/** Navigation state that asks the dock to dive in as soon as it's shown: a Register link on another page sends it. */
export const DIVE_STATE = "diveIn";

/** How the photo is dimmed for the night: its brightness and saturation. */
const NIGHT = [0.74, 0.85] as const;
/** How dark the night is away from the light. Lighter on phones, where few people move the light around to see. */
const DARK = { computer: 0.8, handheld: 0.4 } as const;

/** The dive's parts: leaning out from the dock, falling toward the water, then a moment with eyes closed. */
const DIVE_MS = { lean: 900, fall: 850, dark: 300 };
/** When the eyes begin to close, partway through the fall, and when the dive meets the water, just before they have. */
const CLOSE_MS = DIVE_MS.lean + 480;
const SPLASH_MS = DIVE_MS.lean + DIVE_MS.fall - 150;
/** For people who ask for less motion, the lake fades to black and nothing moves. */
const FADE_MS = 700;
/** How far the view has tipped down toward the water by the end of the fall, in degrees. */
const TIP = 16;
const smooth = (t: number) => t * t * (3 - 2 * t);
const TAU = Math.PI * 2;

/** LIMICON's gilded lettering over the water, top to bottom. */
const TITLE_GOLD = [
  [0, "#fffaf0"], [0.3, "#fbefd6"], [0.47, "#ecd09a"], [0.49, "#b07a34"], [0.58, "#c8903e"], [0.78, "#f4e2bc"], [1, "#ffd9a6"],
] as const;
/** LIMICON's logo font, the same everywhere on the site (app.css → --wordmark-font). */
const TITLE_FONT = "'Marcellus', Georgia, serif";

/** Whether a click on a link should open it as usual: in a new tab or window, say. */
const plainClick = (e: React.MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** A picture dimmed once, as CSS's saturate and brightness filters would. */
function tinted(img: HTMLImageElement, brightness: number, saturate: number): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  const x = cv.getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0);
  const data = x.getImageData(0, 0, cv.width, cv.height);
  tintPixels(data.data, brightness, saturate);
  x.putImageData(data, 0, 0);
  return cv;
}

/** Loads a picture, then hands back its dimmed copy (or the picture itself, untinted). */
function picture(src: string, tint?: [brightness: number, saturate: number]) {
  const p: { img: HTMLImageElement; ready: boolean; drawn: CanvasImageSource | null } = { img: new Image(), ready: false, drawn: null };
  p.img.onload = () => {
    try {
      p.drawn = tint ? tinted(p.img, ...tint) : p.img;
    } catch {
      p.drawn = p.img;
    }
    p.ready = true;
  };
  p.img.src = src;
  return p;
}

/**
 * The home page's welcome: the lake at night, filling the screen. The dock and its sign stand at
 * the left, with Learn More and Register on the planks under it, the moon over the water, and an
 * underwater cave at the right with a small knot glowing inside it. A screen held upright gets its
 * own photo, with the dock across its foot. Visitors carry a light that shows the photo as it really is, at full brightness and
 * colour; elsewhere it rests dim, while the moon, the cave's pulse, LIMICON and the bottles glow on
 * their own. The photo moves, as a looping video over it, unless the visitor asked for less motion
 * or less data; the lake's sound waits for its button, while bottles and the dive have soft sounds of their own. The sign's words shrink to fit it, down to a size that's still easy to read, and then
 * scroll, so whatever admins write never breaks the layout. A bottle opens its message on a sheet
 * of paper held out over a dark veil. The cave is the way in to register: from the dock, the view
 * leans out, tips down and falls toward the water, everything goes black as if eyes had closed, and
 * registration opens in the cave.
 */
export function DockScene({ section, editing }: { section: DockSection; editing?: DockEditing }) {
  const wrap = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lettering = useRef<HTMLCanvasElement>(null);
  const limi = useRef<HTMLAnchorElement>(null);
  const bottleEls = useRef<(HTMLButtonElement | null)[]>([]);
  const tip = useRef<HTMLSpanElement>(null);
  const sign = useRef<HTMLDivElement>(null);
  const signBody = useRef<HTMLDivElement>(null);
  const ctas = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<number[]>([]);
  const readRef = useRef(read);
  readRef.current = read;
  const [open, setOpen] = useState<number | null>(null);
  const asked = useRef(0);
  const [hintGone, setHintGone] = useState(false);
  const ripples = useRef<{ x: number; y: number; t0: number }[]>([]);
  const clock = useRef(0);
  const frameRef = useRef<Frame | null>(null);
  const limiHover = useRef(0);
  const placeRef = useRef<SignPlace | null>(null);
  const spotsRef = useRef(lakeScene("photo").bottles);
  const fitKey = useRef("");
  const closing = useRef<HTMLDivElement>(null);
  const diveStart = useRef<number | null>(null);
  const [diving, setDiving] = useState(false);
  const navigate = useNavigate();
  const canRegister = useContext(CanRegister);

  // The sign is the photo's own, at its own width, taller if the words need it. Its words take the
  // largest size that fits, never smaller than is comfortable to read; past that the sign scrolls.
  // The buttons stand on the dock, centered under it.
  const fitSign = useCallback(() => {
    const sg = sign.current;
    const body = signBody.current;
    const place = placeRef.current;
    if (!sg || !body || !place) return;
    const { edge, pad } = lakeScene(place.mode).sign;
    const px = (a: readonly number[]) => a.map((v) => `${v * place.k}px`).join(" ");
    sg.style.left = `${place.left}px`;
    sg.style.width = `${place.width}px`;
    sg.style.borderWidth = px(edge);
    sg.classList.toggle("lc-sign-tall", place.mode === "tall");
    body.style.margin = px(pad);
    const need = () => {
      const kids = body.children;
      if (!kids.length) return 0;
      return kids[kids.length - 1]!.getBoundingClientRect().bottom - kids[0]!.getBoundingClientRect().top + 4;
    };
    const { min, max } = signFontRange(place);
    let size = max;
    const fit = () => {
      sg.style.fontSize = `${size}px`;
      sg.style.height = "4000px";
      sg.style.height = `${signHeight(place, need())}px`;
    };
    fit();
    while (size > min && body.scrollHeight > body.clientHeight + 1) {
      size -= 0.5;
      fit();
    }
    const height = signHeight(place, need());
    sg.style.top = `${place.top}px`;
    ctas.current?.style.setProperty("--cta-x", `${place.left + place.width / 2}px`);
    // Upright, the dock is a short strip at the foot of the screen: midway down it.
    const under = (wrap.current?.clientHeight ?? 0) - place.top - height;
    ctas.current?.style.setProperty("--cta-bottom", place.mode === "tall" ? `${Math.max(10, (under - (ctas.current?.offsetHeight ?? 0)) / 2)}px` : "22px");
    sg.classList.toggle("lc-scrolls", body.scrollHeight > body.clientHeight + 1);
    sg.classList.toggle("lc-at-end", body.scrollTop + body.clientHeight >= body.scrollHeight - 4);
  }, []);

  // The words changed: fit them again.
  useEffect(() => {
    fitKey.current = "";
  }, [section.sign]);

  useEffect(() => {
    const el = wrap.current!;
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    const over = lettering.current!;
    const o = over.getContext("2d")!;
    const mask = document.createElement("canvas");
    const m = mask.getContext("2d")!;
    const handheld = matchMedia(HANDHELD);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The photo as it is, which the light and the glows show, and dimmed, which the night rests on.
    // Each screen shape's photo loads when it's first needed.
    const lakes = new Map<LakeScene, { photo: ReturnType<typeof picture>; dim: ReturnType<typeof picture> }>();
    const lakeFor = (scene: LakeScene) => {
      let lake = lakes.get(scene);
      if (!lake) lakes.set(scene, (lake = { photo: picture(scene.photo.src), dim: picture(scene.photo.src, [...NIGHT]) }));
      return lake;
    };
    // The lake moving, over the photo, from when it's first needed.
    const still = reduce || !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    let moving: { scene: LakeScene; video: ReturnType<typeof lakeVideo>; ready: boolean } | null = null;
    const bottle = picture(BOTTLE.src, [0.7, 1]);
    const knot = picture(CAVE_KNOT, [1.15, 0.4]);
    let w = 0;
    let h = 0;
    let dpr = 1;
    let sharp = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      w = el.clientWidth;
      h = el.clientHeight;
      for (const k of [cv, mask]) {
        k.width = Math.round(w * dpr);
        k.height = Math.round(h * dpr);
      }
      sharp = Math.min(devicePixelRatio || 1, 3);
      over.width = Math.round(w * sharp);
      over.height = Math.round(h * sharp);
      fitKey.current = "";
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);

    // The photo where the frame puts it. Sky left over above it takes the photo's own sky, upside down.
    const drawPhoto = (to: CanvasRenderingContext2D, img: CanvasImageSource, scene: LakeScene, fr: Frame) => {
      const pw = scene.photo.w * fr.scale;
      to.drawImage(img, fr.x, fr.y, pw, scene.photo.h * fr.scale);
      if (fr.y <= 0) return;
      to.save();
      to.translate(0, fr.y + 0.5);
      to.scale(1, -1);
      to.drawImage(img, 0, 0, scene.photo.w, fr.y / fr.scale, fr.x, 0, pw, fr.y + 0.5);
      to.restore();
    };

    // Lets the photo, as it really is, through ellipses [x, y, rx, ry, strength].
    const shine = (scene: LakeScene, fr: Frame, spots: readonly LitSpot[]) => {
      m.setTransform(1, 0, 0, 1, 0, 0);
      m.clearRect(0, 0, mask.width, mask.height);
      m.setTransform(dpr, 0, 0, dpr, 0, 0);
      m.globalCompositeOperation = "lighter";
      for (const [x, y, rx, ry, a] of spots) {
        if (a <= 0) continue;
        const [sx, sy] = onScreen(fr, x, y);
        const r = rx * fr.scale;
        m.save();
        m.translate(sx, sy);
        m.scale(1, ry / rx);
        const g = m.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(0,0,0,${a})`);
        g.addColorStop(0.55, `rgba(0,0,0,${a * 0.8})`);
        g.addColorStop(1, "rgba(0,0,0,0)");
        m.fillStyle = g;
        m.fillRect(-r, -r, r * 2, r * 2);
        m.restore();
      }
      // One picture at a time keeps only what the last one covers, so the photo and the sky above it go on as one.
      const lit = moving?.ready && moving.scene === scene ? moving.video.lit : lakeFor(scene).photo.img;
      m.globalCompositeOperation = "source-atop";
      drawPhoto(m, lit, scene, fr);
      m.globalCompositeOperation = "source-over";
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(mask, 0, 0);
      c.restore();
    };

    // LIMICON over the water, drawn once per size into its own canvas, then mirrored in the lake. It
    // shows on a layer of its own at the screen's full resolution, so its edges stay sharp; the lake
    // under it is drawn a little coarser. `base`, `pad` and `width` are in screen pixels.
    const title = document.createElement("canvas");
    const titleAt = { key: "", res: 1, base: 0, pad: 0, width: 0 };
    let fontReady = false;
    void document.fonts?.load(`76px ${TITLE_FONT}`).then(() => {
      fontReady = true;
      titleAt.key = "";
    });
    const makeTitle = (size: number, scale: number, res: number) => {
      const key = `${fontReady}|${size}|${scale.toFixed(3)}|${res}|${w}`;
      if (key === titleAt.key) return;
      titleAt.key = key;
      const x = title.getContext("2d")!;
      const word = [..."LIMICON"];
      const measure = (fs: number) => {
        x.font = `400 ${fs}px ${TITLE_FONT}`;
        const ws = word.map((ch) => x.measureText(ch).width);
        return { ws, tw: ws.reduce((p, n) => p + n, 0) + fs * 0.16 * (word.length - 1) };
      };
      // Never wider than nine tenths of the screen.
      let fs = size * scale * res;
      fs *= Math.min(1, (w * res * 0.9) / (measure(fs).tw + fs * 1.2));
      const { ws, tw } = measure(fs);
      const sp = fs * 0.16;
      const pad = fs * 0.6;
      title.width = Math.ceil(tw + pad * 2);
      title.height = Math.ceil(fs * 1.4 + pad * 2);
      x.font = `400 ${fs}px ${TITLE_FONT}`;
      x.textBaseline = "alphabetic";
      const base = pad + fs * 1.05;
      const g = x.createLinearGradient(0, base - fs * 0.75, 0, base);
      for (const [at, col] of TITLE_GOLD) g.addColorStop(at, col);
      x.shadowColor = "rgba(232,176,96,.55)";
      x.shadowBlur = fs * 0.35;
      x.fillStyle = g;
      const write = () => {
        let cx = pad;
        word.forEach((ch, i) => {
          x.fillText(ch, cx, base);
          cx += ws[i]! + sp;
        });
      };
      write();
      x.shadowBlur = 0;
      x.globalAlpha = 0.9;
      write();
      Object.assign(titleAt, { res, base: base / res, pad: pad / res, width: title.width / res });
    };
    const drawTitle = ({ title: at, water }: LakeScene, fr: Frame, t: number) => {
      // The dive resizes it every frame and rushes past it, so full resolution would be wasted there.
      makeTitle(at.size, fr.scale, diveStart.current === null ? sharp : 1);
      const { res, base, width: tw } = titleAt;
      const [cx0, by] = onScreen(fr, at.x, at.y + Math.sin(t * 0.5) * 2);
      const hw = tw / 2 - titleAt.pad;
      const cx = Math.max(hw + 20, Math.min(w - hw - 20, cx0));
      const x0 = Math.round((cx - tw / 2) * sharp) / sharp;
      const y0 = by - base;
      o.globalAlpha = 0.94;
      o.drawImage(title, x0, y0, tw, title.height / res);
      // The reflection: the word upside down about the water's surface, broken by gentle ripples.
      const axis = onScreen(fr, 0, water)[1];
      const rows = Math.ceil(base);
      const step = 2;
      for (let r = 0; r < rows; r += step) {
        const src = base - r;
        const dy = axis + (axis - (y0 + src));
        const d = (dy - axis) / (rows * 1.2);
        const a = 0.22 * (1 - Math.max(0, Math.min(1, d))) * (0.75 + 0.25 * Math.sin(t * 2 + r * 0.3));
        if (a <= 0.01 || src < step) continue;
        o.globalAlpha = a;
        o.drawImage(title, 0, (src - step) * res, title.width, step * res, x0 + Math.sin(t * 1.7 + r * 0.22) * 3 * fr.scale, dy, tw, step);
      }
    };

    // A bottle bobbing on the water, a little darker than the photo, in a soft warm glow that breathes.
    const drawBottle = (fr: Frame, i: number, t: number) => {
      const b = spotsRef.current[i]!;
      if (!bottle.drawn) return;
      const bob = Math.sin(t * 1.1 + b.phase) * 1.6;
      const tilt = Math.sin(t * 0.8 + b.phase) * 0.022;
      const [x, y] = onScreen(fr, b.x, b.y + bob);
      const s = b.s * fr.scale;
      const gl = 0.5 + 0.5 * Math.sin(t * 1.3 + b.phase);
      const [gx, gy] = onScreen(fr, b.x + (b.flip ? -80 : 80) * b.s, b.y - 110 * b.s + bob);
      c.save();
      c.globalCompositeOperation = "lighter";
      glow(c, gx, gy, 330 * s, "255,200,120", 0.05 + 0.04 * gl);
      c.restore();
      c.save();
      c.translate(x, y);
      c.rotate(tilt);
      c.scale(b.flip ? -s : s, s);
      c.globalAlpha = readRef.current.includes(i) ? 0.82 : 0.95;
      c.shadowColor = `rgba(255,205,130,${0.45 + 0.2 * gl})`;
      c.shadowBlur = 14 + 6 * gl;
      c.drawImage(bottle.drawn, -BOTTLE.waterline[0], -BOTTLE.waterline[1], BOTTLE.w, BOTTLE.h);
      c.restore();
    };

    const place = (target: HTMLElement | null, x: number, y: number, width: number, height: number) => {
      if (!target) return;
      target.style.left = `${x}px`;
      target.style.top = `${y}px`;
      target.style.width = `${width}px`;
      target.style.height = `${height}px`;
      target.style.display = x < -20 || x > w + 20 || y < -20 || y > h + 20 ? "none" : "";
    };

    let last = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (clock.current += dt);
      const mode = signMode(w, h);
      const scene = lakeScene(mode);
      const { photo, dim: dimPhoto } = lakeFor(scene);
      const [moonX, moonY, moonR] = scene.moon;
      const spots = scene.bottles;
      spotsRef.current = spots;
      // Jumping in: lean out over the water as the night lifts a little, then fall, tipping down, as the eyes close.
      const rest = homeFrame(mode, w, h);
      let fr = rest;
      const night = handheld.matches ? DARK.handheld : DARK.computer;
      let dark: number = night;
      let reach = 0.5;
      if (diveStart.current !== null) {
        const ms = now - diveStart.current;
        const p1 = smooth(Math.min(1, ms / DIVE_MS.lean));
        const p2 = Math.max(0, Math.min(1, (ms - DIVE_MS.lean) / DIVE_MS.fall)) ** 2;
        const lean = diveFrame(scene, w, h, "lean");
        fr = p2 > 0 ? frameBetween(lean, diveFrame(scene, w, h, "fall"), scene.dive, p2) : frameBetween(rest, lean, scene.dive, p1);
        // Tipped by the browser, a little larger so no edge shows.
        const tip = 0.25 * p1 + 0.75 * p2;
        const tipped = `perspective(${Math.round(h * 1.2)}px) rotateX(${-TIP * tip}deg) scale(${1 + 0.24 * tip})`;
        cv.style.transform = over.style.transform = tipped;
        dark = night + (0.3 - night) * p1;
        reach = 0.5 + 0.2 * p1;
        if (closing.current) closing.current.style.opacity = String(smooth(Math.max(0, Math.min(1, (ms - CLOSE_MS) / (DIVE_MS.lean + DIVE_MS.fall - CLOSE_MS)))));
      }
      frameRef.current = fr;
      const box = el.getBoundingClientRect();
      // Until the visitor moves, the light wanders the lake on its own.
      if (!light.moved && !reduce && !document.querySelector(".lc-paper")) {
        light.x = box.left + w * 0.5 + Math.sin(t * 0.45) * w * 0.26;
        light.y = box.top + h * 0.55 + Math.sin(t * 0.7) * h * 0.16;
        light.active = box.bottom > 0;
        if (Math.random() < 0.4) sparkle(light.x, light.y, 1);
      }
      limiHover.current += ((limi.current?.matches(":hover, :focus-visible") ? 1 : 0) - limiHover.current) * Math.min(1, dt * 6);
      const hv = limiHover.current;

      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      o.setTransform(sharp, 0, 0, sharp, 0, 0);
      o.clearRect(0, 0, w, h);
      c.fillStyle = "#050817";
      c.fillRect(0, 0, w, h);
      if (photo.ready && dimPhoto.drawn) {
        // Turned, or resized past the other photo's shape: that one's video takes over.
        if (moving && moving.scene !== scene) {
          moving.video.stop();
          moving = null;
        }
        if (scene.video && !still) moving ??= { scene, video: lakeVideo(scene.video, scene.photo, NIGHT), ready: false };
        if (moving?.scene === scene) moving.ready = moving.video.update(photo.img, dimPhoto.drawn, dt);
        drawPhoto(c, moving?.ready && moving.scene === scene ? moving.video.dim : dimPhoto.drawn, scene, fr);
        // The night: darker away from the visitor's light.
        const px = light.x - box.left;
        const py = light.y - box.top;
        if (dark > 0) {
          const g = c.createRadialGradient(px, py, 0, px, py, Math.min(w, h) * reach);
          g.addColorStop(0, "rgba(1,3,8,0)");
          g.addColorStop(0.4, `rgba(1,3,8,${dark * 0.3})`);
          g.addColorStop(1, `rgba(1,3,8,${dark})`);
          c.fillStyle = g;
          c.fillRect(0, 0, w, h);
        }
        shine(scene, fr, [[moonX, moonY, moonR, moonR, 0.95]]);
        // The cave's opening, lit by the knot's pulse, with a twinkle now and then somewhere in it.
        const p = knotPulse(t);
        const open = scene.caveOpen;
        shine(scene, fr, [[...open, 0.15 + 0.85 * p]]);
        {
          const [x, y] = onScreen(fr, open[0], open[1]);
          c.save();
          c.globalCompositeOperation = "lighter";
          glow(c, x, y, open[2] * 1.1 * fr.scale, "90,180,190", 0.03 + 0.17 * p);
          c.restore();
        }
        if (diveStart.current === null && !reduce && Math.random() < 0.07) {
          const a = Math.random() * TAU;
          const r = Math.sqrt(Math.random()) * 0.85;
          const [sx, sy] = onScreen(fr, open[0] + Math.cos(a) * r * open[2], open[1] + Math.sin(a) * r * open[3]);
          sparkle(box.left + sx, box.top + sy, 1, { v: 4, vy: 0, g: 0, max: 0.7 + Math.random() * 0.8, col: "200,245,245" });
        }
        // The light: the photo as it really is, at full brightness and colour, where it points.
        if (light.active) {
          const r = (Math.min(w, h) * 0.34) / fr.scale;
          shine(scene, fr, [[(px - fr.x) / fr.scale, (py - fr.y) / fr.scale, r, r, 1]]);
        }
        spots.forEach((_, i) => drawBottle(fr, i, t));
        drawTitle(scene, fr, t);
        // The knot, just inside the cave: barely lit, enough to catch the eye.
        if (knot.drawn) {
          const [x, y] = onScreen(fr, ...scene.cave);
          const kw = scene.knot * fr.scale;
          const kh = (kw * knot.img.naturalHeight) / knot.img.naturalWidth;
          c.save();
          c.globalCompositeOperation = "lighter";
          glow(c, x, y, 120 * fr.scale, "150,200,200", 0.04 + 0.11 * p + 0.05 * hv);
          c.restore();
          c.save();
          c.globalAlpha = Math.min(1, 0.3 + 0.34 * p + 0.2 * hv);
          c.drawImage(knot.drawn, x - kw / 2, y - kh / 2, kw, kh);
          c.restore();
        }
        c.save();
        c.globalCompositeOperation = "lighter";
        {
          const [x, y] = onScreen(fr, moonX, moonY);
          glow(c, x, y, moonR * 1.7 * fr.scale, "210,225,255", 0.08);
        }
        const isRead = readRef.current;
        spots.forEach((b, i) => {
          if (isRead.includes(i)) return;
          const [x, y] = onScreen(fr, ...b.cork);
          glow(c, x, y, Math.max(10, 22 * fr.scale), "220,230,255", 0.1 + 0.08 * Math.sin(t * 1.5 + b.phase));
        });
        for (const b of spots) {
          const age = (t + b.phase * 1.3) % 5;
          if (age > 3) continue;
          const [x, y] = onScreen(fr, b.x, b.y);
          const r = ((16 + age * 26) * fr.scale * b.s) / 0.15;
          c.strokeStyle = `rgba(170,200,240,${0.12 * (1 - age / 3)})`;
          c.lineWidth = 1;
          c.beginPath();
          c.ellipse(x, y, r, r * 0.22, 0, 0, TAU);
          c.stroke();
        }
        const rs = ripples.current;
        for (let i = rs.length - 1; i >= 0; i--) {
          const r = rs[i]!;
          const age = t - r.t0;
          if (age > 3) {
            rs.splice(i, 1);
            continue;
          }
          const [x, y] = onScreen(fr, r.x, r.y);
          for (let k = 0; k < 3; k++) {
            const rr = age - k * 0.35;
            if (rr < 0) continue;
            const radius = rr * 70 * fr.scale;
            c.strokeStyle = `rgba(170,210,240,${0.4 * (1 - age / 3)})`;
            c.lineWidth = 1.3;
            c.beginPath();
            c.ellipse(x, y, radius, radius * 0.25, 0, 0, TAU);
            c.stroke();
          }
        }
        c.restore();
      }

      // What visitors can click, where the photo puts it.
      {
        const [x, y] = onScreen(fr, ...scene.cave);
        place(limi.current, x, y, scene.caveSpot.w * fr.scale, scene.caveSpot.h * fr.scale);
      }
      spots.forEach((b, i) => {
        const [x, y] = onScreen(fr, b.hit.x, b.hit.y);
        place(bottleEls.current[i] ?? null, x, y, Math.max(44, b.hit.w * fr.scale), Math.max(44, b.hit.h * fr.scale));
      });
      // Upright, the tip about the bottles sits centered just above LIMICON's capitals.
      if (tip.current && mode === "tall" && titleAt.key) {
        const [x, y] = onScreen(fr, scene.title.x, scene.title.y);
        const letters = titleAt.pad / 0.6;
        tip.current.style.left = `${x}px`;
        tip.current.style.top = `${y - letters * 0.75 - 14}px`;
        tip.current.style.visibility = "visible";
      }
      const sp = signPlace(fr, mode, h);
      const key = JSON.stringify(sp, (_, v) => (typeof v === "number" ? Math.round(v) : v));
      if (key !== fitKey.current) {
        fitKey.current = key;
        placeRef.current = sp;
        fitSign();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      moving?.video.stop();
    };
  }, [fitSign]);

  // The hint about the light fades a little after the visitor first moves it.
  useEffect(() => {
    const onMove = () => setTimeout(() => setHintGone(true), 2500);
    addEventListener("pointermove", onMove, { once: true });
    return () => removeEventListener("pointermove", onMove);
  }, []);

  useEffect(() => {
    if (editing) return;
    readyEffects();
    if (canRegister) readyBubbles();
  }, [editing, canRegister]);

  // Dives in, then opens registration in the cave, which opens its eyes from the same black.
  const leaving = useRef(false);
  const dive = useCallback(() => {
    if (leaving.current || !canRegister) return;
    leaving.current = true;
    setOpen(null);
    new Image().src = CAVE_VIEW.src;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      closing.current?.animate({ opacity: [0, 1] }, { duration: FADE_MS, easing: "ease-in-out", fill: "forwards" });
      setTimeout(() => void navigate(REGISTER, { state: { dived: true } }), FADE_MS + 100);
      return;
    }
    diveStart.current = performance.now();
    void playDive(SPLASH_MS / 1000);
    setDiving(true);
    document.documentElement.classList.add("lc-diving");
    setTimeout(() => void navigate(REGISTER, { state: { dived: true } }), DIVE_MS.lean + DIVE_MS.fall + DIVE_MS.dark);
  }, [navigate, canRegister]);

  useEffect(() => {
    if (editing) return;
    addEventListener(DIVE_EVENT, dive);
    // Someone tapped Register before the page was ready.
    if (takeEarlyDive()) dive();
    return () => {
      removeEventListener(DIVE_EVENT, dive);
      document.documentElement.classList.remove("lc-diving");
    };
  }, [dive, editing]);

  // Sent back here by a Register link elsewhere: dive in once the lake is showing. The request is
  // wiped from this history entry as it dives, so coming Back here later doesn't dive again.
  const diveRequested = !editing && !!(useLocation().state as Record<string, unknown> | null)?.[DIVE_STATE];
  useEffect(() => {
    if (!diveRequested) return;
    const t = setTimeout(() => {
      history.replaceState({ ...history.state, usr: null }, "");
      dive();
    }, 450);
    return () => clearTimeout(t);
  }, [diveRequested, dive]);

  // A bottle counts as read once its message shows. Clicking another while the paper is on its way
  // opens that one instead, and leaves the first unread, so Next bottle still offers it.
  const openBottle = async (i: number) => {
    const ask = ++asked.current;
    if (!editing) void playBottle();
    const fr = frameRef.current;
    const box = wrap.current?.getBoundingClientRect();
    const spot = spotsRef.current[i]!;
    if (fr && box) {
      ripples.current.push({ x: spot.x, y: spot.y + 10, t0: clock.current });
      const [cx, cy] = onScreen(fr, spot.cork[0], spot.cork[1]);
      sparkle(box.left + cx, box.top + cy + 20, 14, { v: 120, vy: -60, g: 120, col: "190,245,245" });
      setTimeout(() => sparkle(box.left + cx, box.top + cy, 16, { v: 170, vy: -50 }), 300);
    }
    await Promise.all([new Promise((r) => setTimeout(r, 550)), paperReady()]);
    if (ask !== asked.current) return;
    setRead((r) => (r.includes(i) ? r : [...r, i]));
    setOpen(i);
  };

  return (
    <section ref={wrap} aria-label="Welcome to Limicon" data-starlight className={`lc-dock ${diving ? "lc-dock-diving" : ""}`}>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
      <canvas ref={lettering} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      <Link
        ref={limi}
        to={REGISTER}
        className="lc-on lc-limi"
        aria-label="Dive in to register"
        onClick={(e) => {
          if (editing) return e.preventDefault();
          if (!plainClick(e)) return;
          e.preventDefault();
          dive();
        }}
      >
        {canRegister && <span className="lc-q" aria-hidden>{editing ? "Visitors dive in here to register" : "Dive in to register"}</span>}
      </Link>
      {section.bottles.map((bottle, i) => (
        <button
          key={i}
          ref={(el) => {
            bottleEls.current[i] = el;
          }}
          type="button"
          className={`lc-on lc-bottle ${read.includes(i) ? "lc-read" : ""}`}
          aria-label={`Message in a bottle: ${bottle.title}`}
          onClick={() => void openBottle(i)}
        >
          <span className="lc-q" aria-hidden>{bottle.title}</span>
          {read.length === 0 && i === 0 && <BottleTip className="lc-tip-over" />}
        </button>
      ))}
      {read.length === 0 && section.bottles.length > 0 && <BottleTip ref={tip} className="lc-tip-title" />}
      {!editing && <LakeSoundButton className={`absolute top-16 right-3 z-[4] dockwide:top-24 transition-opacity duration-500 ${diving ? "pointer-events-none opacity-0" : ""}`} />}
      <p className={`lc-hint ${hintGone ? "lc-gone" : ""}`} aria-hidden>Move your light to look around</p>
      <div ref={ctas} className="lc-dock-ctas" data-no-light>
        {section.bottles.length > 0 && (
          <button type="button" className="lc-btn lc-btn-ghost lc-cta" onClick={() => void openBottle(0)}>
            <span>Learn More</span>
            <small>Read a message</small>
          </button>
        )}
        <Link
          to={REGISTER}
          className="lc-btn lc-btn-gold lc-cta"
          onClick={(e) => {
            if (editing) return e.preventDefault();
            if (!plainClick(e)) return;
            e.preventDefault();
            dive();
          }}
        >
          <span>Register</span>
          <small>Dive In</small>
        </Link>
      </div>
      <div ref={sign} className="lc-sign" data-no-light>
        <div ref={signBody} className="lc-sign-body" onScroll={fitSignEnd(sign)}>
          {editing ? (
            <EditablePlain value={section.sign} onChange={editing.onSign} label="The sign's words" maxLength={SIGN_MAX} className="my-auto">
              <PlainText text={section.sign} />
            </EditablePlain>
          ) : (
            <PlainText text={section.sign} />
          )}
        </div>
      </div>
      {open !== null && (
        <BottleMessage
          index={open}
          bottles={section.bottles}
          read={read}
          onClose={() => setOpen(null)}
          onNext={(i) => {
            setOpen(null);
            void openBottle(i);
          }}
          onDive={editing ? () => {} : dive}
          editing={editing ? { onBottle: (patch) => editing.onBottle(open, patch) } : undefined}
        />
      )}
      <div ref={closing} aria-hidden className="lc-tunnel-flash lc-dive-dark" />
    </section>
  );
}


/** Says the bottles can be opened. A wide screen shows the one over the first bottle, an upright one the one above LIMICON (app.css → .lc-tip). */
function BottleTip({ className, ref }: { className: string; ref?: React.Ref<HTMLSpanElement> }) {
  return (
    <span ref={ref} className={`lc-tip ${className}`} aria-hidden>
      <span className="lc-fine-only">Click</span>
      <span className="lc-touch-only">Tap</span> a bottle to read its message
    </span>
  );
}

/** Marks a scrolled sign as read to its end, which drops the fade at its foot. */
const fitSignEnd = (sign: React.RefObject<HTMLDivElement | null>) => (event: React.UIEvent<HTMLDivElement>) => {
  const body = event.currentTarget;
  sign.current?.classList.toggle("lc-at-end", body.scrollTop + body.clientHeight >= body.scrollHeight - 4);
};

const paperImages = new Map<string, HTMLImageElement>();
/** The paper is a large picture: the first bottle waits for it, up to eight seconds. */
function paperReady(): Promise<void> {
  const src = matchMedia(HANDHELD).matches ? SCROLL_PAPER : PAPER;
  let img = paperImages.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    paperImages.set(src, img);
  }
  if (img.complete && img.naturalWidth) return Promise.resolve();
  return Promise.race([img.decode().catch(() => {}), new Promise<void>((r) => setTimeout(r, 8000))]);
}

/** A phone's message text, in pixels: the largest that shows the whole message and its buttons. */
const NOTE_FONT = { min: 12, max: 17 };

/**
 * A bottle's message over a dark veil: on a sheet of paper held out by two hands, or on a phone, on
 * the About page's paper scroll, whose words shrink until everything fits without scrolling.
 */
function BottleMessage({ index, bottles, read, onClose, onNext, onDive, editing }: {
  index: number;
  bottles: { title: string; message: string }[];
  read: number[];
  onClose: () => void;
  onNext: (index: number) => void;
  onDive: () => void;
  editing?: { onBottle: (patch: Partial<DockBottle>) => void };
}) {
  const close = useRef<HTMLButtonElement>(null);
  const bottle = bottles[index]!;
  const next = bottles.findIndex((_, i) => i !== index && !read.includes(i));
  useEffect(() => {
    close.current?.focus();
    // Escape while writing only leaves the words; another Escape puts the message away.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !(e.target as HTMLElement).closest?.("[data-edit]") && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  const [handheld] = useState(() => matchMedia(HANDHELD).matches);
  const note = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!handheld) return;
    const fit = () => {
      const el = note.current;
      const veil = el?.parentElement;
      if (!el || !veil) return;
      for (let size = NOTE_FONT.max; size >= NOTE_FONT.min; size -= 0.5) {
        el.style.fontSize = `${size}px`;
        if (veil.scrollHeight <= veil.clientHeight) break;
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [handheld, bottle.title, bottle.message, next]);
  const putAway = <button ref={close} type="button" className="lc-x lc-x-paper" aria-label="Put the message away" onClick={onClose}>×</button>;
  const words = (
    <>
      <p className="lc-eyebrow">A message in a bottle</p>
      {editing ? (
        <>
          <EditableLine as="h2" value={bottle.title} onChange={(title) => editing.onBottle({ title })} label="The bottle's question" maxLength={BOTTLE_TITLE_MAX} />
          <EditablePlain value={bottle.message} onChange={(message) => editing.onBottle({ message })} label="The bottle's message" maxLength={BOTTLE_MESSAGE_MAX}>
            <PlainText text={bottle.message} />
          </EditablePlain>
        </>
      ) : (
        <>
          <h2 id="lc-bottle-title">{bottle.title}</h2>
          <PlainText text={bottle.message} />
        </>
      )}
      <div className="lc-row">
        {next >= 0 && (
          <button type="button" className="lc-btn lc-btn-ghost" onClick={() => onNext(next)}>Next bottle</button>
        )}
        <Link
          to={REGISTER}
          className="lc-btn lc-btn-gold"
          onClick={(e) => {
            if (!plainClick(e)) return;
            e.preventDefault();
            onDive();
          }}
        >
          Dive in
        </Link>
      </div>
    </>
  );
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lc-bottle-title"
      className={`lc-paper ${handheld ? "lc-paper-note" : ""}`}
      data-no-light
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {handheld ? (
        <div ref={note} className="lc-note">
          <PaperScroll>
            {putAway}
            {words}
          </PaperScroll>
        </div>
      ) : (
        <div className="lc-sheet">
          {putAway}
          <div className="lc-words">{words}</div>
        </div>
      )}
    </div>
  );
}
