import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { EditPageLink } from "~/components/edit-page-link";
import { risingBubbles } from "~/components/rising-bubbles";
import { playSwim, readySwim, wakeSound } from "~/components/site-sound";
import { StarField } from "~/components/star-field";
import { glow } from "~/components/star-light";
import { between, frameOf, onScreen } from "~/lib/dock";
import {
  ARRIVAL_ZOOM,
  CAVE_VIEW,
  DIVE_WATER,
  lightAt,
  OUTSIDE_CAMERA,
  stepZoom,
  strokeBob,
  surfaceBob,
  tunnelCamera,
  UNDER_VIEW,
  underCamera,
  SWIM_MS,
  swimsOn,
  type TunnelStep,
} from "~/lib/tunnel";

type Ease = (t: number) => number;
const ease: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn: Ease = (t) => t * t * t;
/** Gentler than `ease`: no rush in the middle. */
const drift: Ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

/** After the dive, in milliseconds: rising under the water, its light melting into the cave's, and settling on the surface. */
const SURFACING = { under: 1500, melt: 1900, settle: 2600 };
/** How long the water's color takes to clear at the start of that. */
const CLEAR_MS = 450;
/** For people who ask for less motion, how long the water's color takes to clear over a still cave. */
const FADE_MS = 1000;

/**
 * The sea cave registration swims through, with the head above water, filling the screen behind the step's form. Each step
 * swims closer to the daylight at its end, which glows brighter, rising and falling with the
 * strokes, to the sound of swimming. Going back is silent.
 *
 * - `arrive`: just dived in from the dock. The view rises through the water toward the light, among
 *   bubbles, and that light melts into the daylight at the cave's opening.
 *   Then `onSettled` runs, so the form can come in, while the view settles on the water. For people
 *   who ask for less motion, the water's color clears over a still cave.
 * - `fromPayment`: just back from payment, so the scene opens at the payment step and swims on.
 * - `leave`: the last step is done. The view goes out through the cave's opening until the screen
 *   is white, then `onLeft` runs. The white stays, for "Welcome to Limicon" to fade in from.
 */
export function TunnelScene({
  step,
  arrive = false,
  leave = false,
  fromPayment = false,
  onSettled,
  onLeft,
}: {
  step: TunnelStep;
  arrive?: boolean;
  leave?: boolean;
  fromPayment?: boolean;
  onSettled?: () => void;
  onLeft?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flashEl = useRef<HTMLDivElement>(null);
  // rise: how far up through the water after the dive. melt: how far the water has given way
  // to the cave. settle: how far through settling on the surface. z, k: the cave's zoom and light. out: how far through the opening. swim: how far through the swim to this step. flash: how much flashCol covers the screen.
  const from = fromPayment ? "payment" : step;
  const view = useRef({ rise: 0, melt: arrive ? 0 : 1, settle: arrive ? 0 : 1, z: arrive ? ARRIVAL_ZOOM : stepZoom(from), k: lightAt(from), out: 0, swim: 1, flash: arrive ? 1 : 0, flashCol: DIVE_WATER });
  const tweens = useRef<{ from: Record<string, number>; to: Record<string, number>; t0: number; dur: number; ez: Ease; done?: () => void }[]>([]);
  // The scene's own time, in milliseconds. It never leaps ahead, so a device that stalls sees the rest late rather than missing it.
  const clock = useRef(0);
  const size = useRef({ w: 0, h: 0 });
  const callbacks = useRef({ onSettled, onLeft });
  callbacks.current = { onSettled, onLeft };
  const reduce = useRef(false);

  const tween = (to: Record<string, number>, dur: number, ez: Ease = ease, done?: () => void) => {
    const v = view.current as unknown as Record<string, number>;
    const from: Record<string, number> = {};
    for (const k in to) from[k] = v[k]!;
    tweens.current.push({ from, to, t0: clock.current, dur: reduce.current ? Math.min(dur, 250) : dur, ez, done });
  };

  useEffect(() => {
    reduce.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bubbles = arrive && !reduce.current ? risingBubbles() : null;
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      size.current = { w: innerWidth, h: innerHeight };
      cv.width = Math.round(innerWidth * dpr);
      cv.height = Math.round(innerHeight * dpr);
    };
    resize();
    addEventListener("resize", resize);
    // The rise starts once both pictures are ready, or after a moment regardless.
    let started = false;
    const start = () => {
      if (started || !arrive) return;
      started = true;
      const settled = () => callbacks.current.onSettled?.();
      if (reduce.current) {
        Object.assign(view.current, { melt: 1, settle: 1, z: stepZoom(step) });
        tweens.current.push({ from: { flash: 1 }, to: { flash: 0 }, t0: clock.current, dur: FADE_MS, ez: ease, done: settled });
        return;
      }
      bubbles?.rise((SURFACING.under + SURFACING.melt * 0.5) / 1000, 1);
      tween({ flash: 0 }, CLEAR_MS);
      tween({ rise: 1 }, SURFACING.under + SURFACING.melt * 0.4, drift);
      tween({}, SURFACING.under, ease, () => {
        void playSwim();
        tween({ melt: 1 }, SURFACING.melt, drift, settled);
        tween({ settle: 1, z: stepZoom(step) }, SURFACING.settle, ease);
      });
    };
    const slow = setTimeout(start, 1500);
    const cave = new Image();
    const under = arrive ? new Image() : null;
    cave.src = CAVE_VIEW.src;
    if (under) under.src = UNDER_VIEW.src;
    // Unpacked before the rise, so it doesn't stall partway.
    void Promise.all([cave, under].map((picture) => picture?.decode())).then(start, () => {});

    // The view from under the water, blurred until only its light and color are left: shrunk to a few
    // pixels and enlarged again, since some browsers ignore the canvas's own `filter`.
    let haze: HTMLCanvasElement | null = null;
    const hazeOf = (picture: HTMLImageElement) => {
      let from: CanvasImageSource = picture;
      for (const width of [150, 40, 14, 40, 150]) {
        const to = document.createElement("canvas");
        to.width = width;
        to.height = Math.round(width * (UNDER_VIEW.h / UNDER_VIEW.w));
        const x = to.getContext("2d")!;
        x.imageSmoothingQuality = "high";
        x.drawImage(from, 0, 0, to.width, to.height);
        from = haze = to;
      }
    };

    // Under the water, melting away as `melt` goes from 0 to 1. Near the light it blurs, so no edge of
    // it ever lies across the cave, and the glow draws in to the cave's opening.
    const drawUnder = (w: number, h: number, dt: number) => {
      const { melt, rise } = view.current;
      const fr = frameOf(w, h, underCamera(w, rise + melt * 0.35), UNDER_VIEW);
      c.save();
      const thin = Math.max(0, (melt - 0.25) / 0.75);
      const blur = Math.max(0, Math.min(1, (rise - 0.55) / 0.42));
      c.globalAlpha = 1 - thin;
      if (under?.complete && under.naturalWidth) {
        const at = [fr.x, fr.y, UNDER_VIEW.w * fr.scale, UNDER_VIEW.h * fr.scale] as const;
        if (blur < 1) c.drawImage(under, ...at);
        if (!haze) hazeOf(under);
        c.globalAlpha *= blur;
        if (blur > 0) c.drawImage(haze!, ...at);
      } else {
        c.fillStyle = `rgb(${DIVE_WATER})`;
        c.fillRect(0, 0, w, h);
      }
      c.restore();
      bubbles?.draw(c, w, h, dt);
      const [ux, uy] = onScreen(fr, ...UNDER_VIEW.light);
      const [cx, cy] = onScreen(frameOf(w, h, tunnelCamera(w, view.current.z), CAVE_VIEW), ...CAVE_VIEW.light);
      const swell = Math.sin(Math.PI * Math.min(1, rise * 0.4 + melt * 0.6));
      c.save();
      c.globalCompositeOperation = "lighter";
      glow(c, ux + (cx - ux) * melt, uy + (cy - uy) * melt, Math.max(w, h) * (0.75 - 0.4 * melt), "222,234,224", 0.26 * swell * rise);
      c.restore();
    };

    let last = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock.current += dt * 1000;
      const v = view.current as unknown as Record<string, number>;
      const list = tweens.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const tw = list[i]!;
        const p = Math.min(1, (clock.current - tw.t0) / tw.dur);
        const e = tw.ez(p);
        for (const k in tw.to) v[k] = tw.from[k]! + (tw.to[k]! - tw.from[k]!) * e;
        if (p >= 1) {
          list.splice(i, 1);
          tw.done?.();
        }
      }
      const { w, h } = size.current;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#06080c";
      c.fillRect(0, 0, w, h);
      const { z, k, out, swim, melt, settle } = view.current;
      // The daylight at the cave's opening grows a little with each step, and floods in on the way out.
      // It's also drawn behind the water's color before the rise, so it's quick to draw when it starts to show.
      if ((melt > 0 || view.current.flash === 1) && cave.complete && cave.naturalWidth) {
        const fr = frameOf(w, h, between(tunnelCamera(w, z, strokeBob(swim) + surfaceBob(settle)), OUTSIDE_CAMERA, out), CAVE_VIEW);
        c.drawImage(cave, fr.x, fr.y, CAVE_VIEW.w * fr.scale, CAVE_VIEW.h * fr.scale);
        const [lx, ly] = onScreen(fr, ...CAVE_VIEW.light);
        c.save();
        c.globalCompositeOperation = "lighter";
        glow(c, lx, ly, (95 + k * 33) * fr.scale, "255,226,180", 0.06 + k * 0.03 + out * 0.4);
        glow(c, lx, ly, (40 + k * 14) * fr.scale, "255,246,230", 0.05 + k * 0.03 + out * 0.4);
        c.restore();
      }
      if (melt < 1) drawUnder(w, h, dt);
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
      // A picture still on its way mustn't start the rise once the scene is gone.
      started = true;
      removeEventListener("resize", resize);
    };
    // The scene is set up once; steps and leaving move it below.
  }, []);

  // A new step: swim on toward the light, or step back from it.
  const at = useRef<TunnelStep>(from);
  useEffect(() => {
    if (leave || at.current === step) return;
    if (swimsOn(at.current, step) && !reduce.current) {
      void playSwim();
      view.current.swim = 0;
      tween({ swim: 1 }, SWIM_MS, (t) => t);
    }
    at.current = step;
    tween({ z: stepZoom(step), k: lightAt(step) }, SWIM_MS);
  }, [step, leave]);

  // Out through the cave's opening, until the screen is white.
  useEffect(() => {
    if (!leave) return;
    view.current.flashCol = "255,246,236";
    if (!reduce.current) void playSwim();
    tween({ out: 1 }, SWIM_MS, easeIn, () => tween({ flash: 1 }, 500, ease, () => callbacks.current.onLeft?.()));
  }, [leave]);

  return (
    <>
      <canvas ref={canvas} aria-hidden className="lc-tunnel-canvas" />
      {/* The water's color from the first paint after the dive, so the cave doesn't show too soon. */}
      <div ref={flashEl} aria-hidden className="lc-tunnel-flash" style={arrive ? { opacity: 1, background: `rgb(${DIVE_WATER})` } : undefined} />
    </>
  );
}

/**
 * A registration page in the tunnel: the scene behind, the step's form on a pane of dark glass,
 * and the steps along the bottom (`progress`). Every registration page renders one at its root,
 * so moving between steps keeps the scene and swims on rather than starting again. After the
 * dive from the dock, the glass comes in once the cave is in view.
 */
export function TunnelPage({ step, progress, wide = false, fromPayment = false, preview = false, edit = null, children }: {
  step: TunnelStep;
  progress?: React.ReactNode;
  wide?: boolean;
  /** Back from payment: open at the payment step and swim on. */
  fromPayment?: boolean;
  /** The console's preview: no X, and nothing typed is kept or put back. */
  preview?: boolean;
  /** Where admins edit this step's wording: shows the site's Edit this page button. */
  edit?: string | null;
  children: React.ReactNode;
}) {
  const dived = !!(useLocation().state as { dived?: boolean } | null)?.dived;
  const [shown, setShown] = useState(!dived);
  // The dive is wiped from this history entry as it plays, so refreshing or coming Back doesn't plunge in again.
  useEffect(() => {
    if (dived) history.replaceState({ ...history.state, usr: null }, "");
  }, [dived]);
  useEffect(readySwim, []);
  const pane = useRef<HTMLElement>(null);
  useKeptAnswers(pane, step, !preview);
  return (
    // The swim is heard when the next step opens, after the click, so the click readies it.
    <div className="lc-tunnel" onClick={(e) => (e.target as Element).closest("button, a") && wakeSound()}>
      <TunnelScene step={step} arrive={dived} fromPayment={fromPayment} onSettled={() => setShown(true)} />
      <main ref={pane} className={`lc-reg ${wide ? "lc-reg-wide" : ""} ${shown ? "" : "lc-reg-out"}`}>
        {/* Steps already saved stay saved; what's typed on this page is kept in the browser. */}
        {!preview && <Link to="/" className="lc-x" aria-label="Leave registration and go to the home page" onClick={() => keepAnswers(pane.current, step)}>×</Link>}
        {children}
      </main>
      {edit && <EditPageLink raised to={edit} onClick={() => keepAnswers(pane.current, step)} />}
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
  // An email or its code is quicker to type again than safe to leave on a shared computer.
  if (!form || step === "start" || step === "connect") return;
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
function useKeptAnswers(pane: React.RefObject<HTMLElement | null>, step: TunnelStep, on: boolean) {
  useEffect(() => {
    if (!on) return;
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
  }, [pane, step, on]);
}

const HELLO_MS = 3000;
const HELLO_FADE_MS = 700;

/**
 * The end of registering, over the Members home: out through the light at the end of the cave, the
 * white fades into "Welcome to Limicon" over the knot in its twinkling stars, which gives way to the Members area after a
 * few seconds. Then `onDone` runs, and the welcome tour can open.
 */
export function Arrival({ title, onDone }: { title: string; onDone: () => void }) {
  const [phase, setPhase] = useState<"leave" | "hello" | "out">("leave");
  const done = useRef(onDone);
  done.current = onDone;
  // Once the welcome is up, it stays a few seconds, then fades into the Members area.
  const left = phase !== "leave";
  useEffect(() => {
    if (!left) return;
    const out = setTimeout(() => setPhase("out"), HELLO_MS);
    const end = setTimeout(() => done.current(), HELLO_MS + HELLO_FADE_MS);
    return () => {
      clearTimeout(out);
      clearTimeout(end);
    };
  }, [left]);
  if (phase === "leave") {
    return (
      <div className="lc-arrival" aria-hidden>
        <TunnelScene step="connect" leave onLeft={() => setPhase("hello")} />
      </div>
    );
  }
  return (
    <div role="status" className={`lc-hello ${phase === "out" ? "lc-out" : ""}`}>
      <StarField className="lc-stars" />
      <h2>{title}</h2>
      <div className="lc-knot" aria-hidden />
    </div>
  );
}
