import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { glow } from "~/components/star-light";
import { frameOf, onScreen } from "~/lib/dock";
import { ARRIVAL_ZOOM, lightAt, stepZoom, SURFACE_ZOOM, tunnelCamera, tunnelView, type TunnelStep } from "~/lib/tunnel";

type Ease = (t: number) => number;
const ease: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn: Ease = (t) => t * t * t;
const easeOut: Ease = (t) => 1 - Math.pow(1 - t, 3);

type Bubble = { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number };

/**
 * The tunnel registration swims through, filling the screen behind the step's form. Each step
 * glides closer to the light at its end, which glows brighter, and never pulls back.
 *
 * - `arrive`: just dived in from the dock. The sea-green flash of the water clears over the whole
 *   tunnel, which glides in to the step; then `onSettled` runs, so the form can come in.
 * - `surface`: the last step is done. The camera rushes through the light until the screen is
 *   white, then `onSurfaced` runs. The white stays, for "Welcome to Limicon" to fade in from.
 */
export function TunnelScene({
  step,
  arrive = false,
  surface = false,
  onSettled,
  onSurfaced,
}: {
  step: TunnelStep;
  arrive?: boolean;
  surface?: boolean;
  onSettled?: () => void;
  onSurfaced?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flashEl = useRef<HTMLDivElement>(null);
  const view = useRef({ z: arrive ? ARRIVAL_ZOOM : stepZoom(step), k: lightAt(step), flash: arrive ? 1 : 0, flashCol: "200,245,245" });
  const tweens = useRef<{ from: Record<string, number>; to: Record<string, number>; t0: number; dur: number; ez: Ease; done?: () => void }[]>([]);
  const bubbles = useRef<Bubble[]>([]);
  const size = useRef({ w: 0, h: 0 });
  const callbacks = useRef({ onSettled, onSurfaced });
  callbacks.current = { onSettled, onSurfaced };
  const reduce = useRef(false);

  const tween = (to: Record<string, number>, dur: number, ez: Ease = ease, done?: () => void) => {
    const v = view.current as unknown as Record<string, number>;
    const from: Record<string, number> = {};
    for (const k in to) from[k] = v[k]!;
    tweens.current.push({ from, to, t0: performance.now(), dur: reduce.current ? Math.min(dur, 250) : dur, ez, done });
  };
  const bubble = (n: number, x: () => number, y: () => number, o: { vy: number; v: number; r: [number, number] }) => {
    for (let i = 0; i < n; i++) {
      bubbles.current.push({
        x: x(), y: y(), vx: (Math.random() - 0.5) * o.v, vy: o.vy * (0.6 + Math.random() * 0.8),
        r: o.r[0] + Math.random() * (o.r[1] - o.r[0]), life: 0, max: 1.2 + Math.random(),
      });
    }
  };

  useEffect(() => {
    reduce.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    // The wide photo, or the upright one on screens taller than wide; each loads when first needed.
    const photos = new Map<string, HTMLImageElement>();
    const photoFor = (src: string) => {
      let im = photos.get(src);
      if (!im) {
        im = new Image();
        im.onload = settle;
        im.src = src;
        photos.set(src, im);
      }
      return im;
    };
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      size.current = { w: innerWidth, h: innerHeight };
      cv.width = Math.round(innerWidth * dpr);
      cv.height = Math.round(innerHeight * dpr);
    };
    resize();
    addEventListener("resize", resize);
    // After the dive, the water clears as soon as the tunnel is there, or after a moment regardless.
    let arrived = false;
    const settle = () => {
      if (arrived) return;
      arrived = true;
      if (arrive) {
        const { w, h } = size.current;
        if (!reduce.current) bubble(70, () => Math.random() * w, () => h * 0.4 + Math.random() * h * 0.6, { vy: -360, v: 40, r: [2, 9] });
        tween({ flash: 0 }, 1100, easeOut);
        tween({ z: stepZoom(step) }, 3000, ease, () => callbacks.current.onSettled?.());
      }
    };
    const slow = setTimeout(settle, 1500);
    photoFor(tunnelView(size.current.w, size.current.h).src);

    let last = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const v = view.current as unknown as Record<string, number>;
      const list = tweens.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const tw = list[i]!;
        const p = Math.min(1, (now - tw.t0) / tw.dur);
        const e = tw.ez(p);
        for (const k in tw.to) v[k] = tw.from[k]! + (tw.to[k]! - tw.from[k]!) * e;
        if (p >= 1) {
          list.splice(i, 1);
          tw.done?.();
        }
      }
      const { w, h } = size.current;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#02101a";
      c.fillRect(0, 0, w, h);
      const shot = tunnelView(w, h);
      const photo = photoFor(shot.src);
      if (photo.complete && photo.naturalWidth) {
        const { z, k } = view.current;
        const fr = frameOf(w, h, tunnelCamera(w, h, z), shot);
        c.drawImage(photo, fr.x, fr.y, shot.w * fr.scale, shot.h * fr.scale);
        // The light at the end glows like the orange doorway in the Members area, growing with each step.
        const [lx, ly] = onScreen(fr, ...shot.light);
        c.save();
        c.globalCompositeOperation = "lighter";
        glow(c, lx, ly, (70 + k * 70) * fr.scale, "255,120,30", 0.55 + k * 0.08);
        glow(c, lx, ly, (36 + k * 36) * fr.scale, "255,170,70", 0.7 + k * 0.06);
        glow(c, lx, ly, (14 + k * 12) * fr.scale, "255,245,215", 0.75 + k * 0.05);
        const bs = bubbles.current;
        for (let i = bs.length - 1; i >= 0; i--) {
          const b = bs[i]!;
          b.life += dt;
          if (b.life > b.max) {
            bs.splice(i, 1);
            continue;
          }
          b.x += b.vx * dt + Math.sin(b.life * 6 + b.r) * 0.4;
          b.y += b.vy * dt;
          b.vy -= 20 * dt;
          c.strokeStyle = `rgba(200,245,255,${(1 - b.life / b.max) * 0.7})`;
          c.lineWidth = 1;
          c.beginPath();
          c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          c.stroke();
        }
        c.restore();
      }
      if (flashEl.current) {
        flashEl.current.style.opacity = String(view.current.flash);
        flashEl.current.style.background = `rgb(${view.current.flashCol})`;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(slow);
      removeEventListener("resize", resize);
    };
    // The scene is set up once; steps and surfacing move it below.
  }, []);

  // A new step: swim on toward the light, with a few bubbles.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const { w, h } = size.current;
    if (!reduce.current) bubble(12, () => w * (0.3 + Math.random() * 0.4), () => h * 0.9, { vy: -140, v: 30, r: [2, 6] });
    tween({ z: stepZoom(step), k: lightAt(step) }, 2400);
  }, [step]);

  // Through the light at the end of the tunnel, until the screen is white.
  useEffect(() => {
    if (!surface) return;
    view.current.flashCol = "255,246,236";
    tween({ k: 7 }, 2600, easeIn);
    tween({ z: SURFACE_ZOOM }, 2600, easeIn, () => tween({ flash: 1 }, 500, ease, () => callbacks.current.onSurfaced?.()));
  }, [surface]);

  return (
    <>
      <canvas ref={canvas} aria-hidden className="lc-tunnel-canvas" />
      <div ref={flashEl} aria-hidden className="lc-tunnel-flash" />
    </>
  );
}

/**
 * A registration page in the tunnel: the scene behind, the step's form on a pane of dark glass,
 * and the steps along the bottom (`progress`). Every registration page renders one at its root,
 * so moving between steps keeps the scene and swims on rather than starting again. After the
 * dive from the dock, the glass comes in once the tunnel has glided into place.
 */
export function TunnelPage({ step, progress, wide = false, children }: { step: TunnelStep; progress?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  const dived = !!(useLocation().state as { dived?: boolean } | null)?.dived;
  const [shown, setShown] = useState(!dived);
  const pane = useRef<HTMLDivElement>(null);
  useKeptAnswers(pane, step);
  return (
    <div className="lc-tunnel">
      <TunnelScene step={step} arrive={dived} onSettled={() => setShown(true)} />
      <div ref={pane} className={`lc-reg ${wide ? "lc-reg-wide" : ""} ${shown ? "" : "lc-reg-out"}`}>
        {/* Steps already saved stay saved; what's typed on this page is kept in the browser. */}
        <Link to="/" className="lc-x" aria-label="Leave registration and go to the home page" onClick={() => keepAnswers(pane.current, step)}>×</Link>
        {children}
      </div>
      {progress && <div className={`lc-reg-path ${shown ? "" : "lc-reg-out"}`}>{progress}</div>}
    </div>
  );
}

const keptKey = (step: TunnelStep) => `lc-registration:${step}`;
/** The fields a person types or picks in, by name. Controlled fields, such as the coupon box, are left alone. */
function keptFields(form: HTMLFormElement) {
  const fields: (HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)[] = [];
  for (const el of Array.from(form.elements) as unknown[]) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    if (el.name && el.type !== "hidden" && el.type !== "file" && el.type !== "submit" && el.name !== "coupon") fields.push(el);
  }
  return fields;
}

/** Keeps this page's unsaved answers in the browser when someone leaves registration with the X. */
function keepAnswers(pane: HTMLElement | null, step: TunnelStep) {
  const form = pane?.querySelector("form");
  if (!form) return;
  const answers: Record<string, string | string[]> = {};
  for (const el of keptFields(form)) {
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (!el.checked) continue;
      if (el.type === "radio") answers[el.name] = el.value;
      else answers[el.name] = [...((answers[el.name] as string[] | undefined) ?? []), el.value];
    } else answers[el.name] = el.value;
  }
  try {
    localStorage.setItem(keptKey(step), JSON.stringify(answers));
  } catch {
    // Private browsing can refuse storage; the saved steps are still kept.
  }
}

/** Puts back the answers kept for this step, once, and forgets them when the page is saved. */
function useKeptAnswers(pane: React.RefObject<HTMLDivElement | null>, step: TunnelStep) {
  useEffect(() => {
    const form = pane.current?.querySelector("form");
    if (!form) return;
    let kept: Record<string, string | string[]> | null = null;
    try {
      kept = JSON.parse(localStorage.getItem(keptKey(step)) ?? "null");
      localStorage.removeItem(keptKey(step));
    } catch {
      return;
    }
    if (!kept) return;
    for (const el of keptFields(form)) {
      const value = kept[el.name];
      if (value === undefined) {
        if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = false;
        continue;
      }
      if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
        el.checked = Array.isArray(value) ? value.includes(el.value) : value === el.value;
      } else el.value = String(value);
    }
  }, [pane, step]);
}

const HELLO_MS = 3000;
const HELLO_FADE_MS = 700;

/**
 * The end of registering, over the Members home: through the light at the end of the tunnel, the
 * white fades into "Welcome to Limicon" over the knot, which gives way to the Members area after a
 * few seconds. Then `onDone` runs, and the welcome tour can open.
 */
export function Arrival({ onDone }: { onDone: () => void }) {
  const [phase, setPhase] = useState<"rise" | "hello" | "out">("rise");
  const done = useRef(onDone);
  done.current = onDone;
  // Once the welcome is up, it stays a few seconds, then fades into the Members area.
  const risen = phase !== "rise";
  useEffect(() => {
    if (!risen) return;
    const out = setTimeout(() => setPhase("out"), HELLO_MS);
    const end = setTimeout(() => done.current(), HELLO_MS + HELLO_FADE_MS);
    return () => {
      clearTimeout(out);
      clearTimeout(end);
    };
  }, [risen]);
  if (phase === "rise") {
    return (
      <div className="lc-arrival" aria-hidden>
        <TunnelScene step="profile" surface onSurfaced={() => setPhase("hello")} />
      </div>
    );
  }
  return (
    <div role="status" className={`lc-hello ${phase === "out" ? "lc-out" : ""}`}>
      <h2>Welcome to Limicon</h2>
      <div className="lc-knot" aria-hidden />
    </div>
  );
}
