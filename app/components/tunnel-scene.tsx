import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { EditPageLink } from "~/components/edit-page-link";
import { risingBubbles } from "~/components/rising-bubbles";
import { StarField } from "~/components/star-field";
import { glow } from "~/components/star-light";
import { between, frameOf, onScreen } from "~/lib/dock";
import {
  ARRIVAL_ZOOM,
  atExit,
  CAVE_VIEW,
  exitCamera,
  EXIT_VIEW,
  lightAt,
  stepZoom,
  SURFACE_CAMERA,
  tunnelCamera,
  type TunnelStep,
} from "~/lib/tunnel";

type Ease = (t: number) => number;
const ease: Ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn: Ease = (t) => t * t * t;
const easeOut: Ease = (t) => 1 - Math.pow(1 - t, 3);

/** How long the bubbles rush past, in milliseconds, before the first step's form comes in. */
const ARRIVAL_MS = 2000;
/** The pale blue the dive breaks into the water in, and how long it takes to clear. */
const SPLASH = { color: "200,245,245", ms: 1100 };
/** For people who ask for less motion, how long the black takes to clear over a still tunnel. */
const FADE_MS = 1000;

/**
 * The underwater cave registration swims through, filling the screen behind the step's form. Each
 * step glides closer to the light at its end, which glows brighter, and never pulls back. Bubbles
 * belong to the plunge from the dock, so only arriving has them. Connecting an email, after
 * payment, fades to the cave's exit and rises to look up at the light on the water.
 *
 * - `arrive`: just dived in through the cave's opening. A flash of pale blue clears over the whole tunnel, which
 *   glides in to the step through two seconds of bubbles; then `onSettled` runs, so the form can come in.
 *   For people who ask for less motion, black clears, slowly, over a still tunnel.
 * - `fadeToExit`: just back from payment. The last step opens in the cave and fades to its exit;
 *   otherwise it opens at the exit, already looking up at the light.
 * - `surface`: the last step is done. The camera rises through the light at the exit until the
 *   screen is white, then `onSurfaced` runs. The white stays, for "Welcome to Limicon" to fade in from.
 */
export function TunnelScene({
  step,
  arrive = false,
  surface = false,
  fadeToExit = false,
  onSettled,
  onSurfaced,
}: {
  step: TunnelStep;
  arrive?: boolean;
  surface?: boolean;
  fadeToExit?: boolean;
  onSettled?: () => void;
  onSurfaced?: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const flashEl = useRef<HTMLDivElement>(null);
  // z, k: the cave's zoom and light. mix: how much the exit shows over it; ep: how far its camera has
  // risen; ek: its light; surf: how far through that light toward the surface.
  const view = useRef({
    z: arrive ? ARRIVAL_ZOOM : stepZoom(step), k: lightAt(step), flash: arrive ? 1 : 0, flashCol: "0,0,0",
    mix: atExit(step) && !fadeToExit ? 1 : 0, ep: atExit(step) && !fadeToExit ? 1 : 0, ek: 0, surf: 0,
  });
  const tweens = useRef<{ from: Record<string, number>; to: Record<string, number>; t0: number; dur: number; ez: Ease; done?: () => void }[]>([]);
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

  useEffect(() => {
    reduce.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rising = arrive ? risingBubbles() : null;
    const cv = canvas.current!;
    const c = cv.getContext("2d")!;
    // The cave and its exit, each loading when first needed.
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
    // After the dive, the water stays dark until the splash; with less motion, it's black until it clears.
    if (arrive && !reduce.current) Object.assign(view.current, { flash: 0, flashCol: SPLASH.color });
    // The splash comes as soon as the tunnel is there, or after a moment regardless.
    let arrived = false;
    const settle = () => {
      if (arrived) return;
      arrived = true;
      if (arrive && reduce.current) {
        view.current.z = stepZoom(step);
        tweens.current.push({ from: { flash: 1 }, to: { flash: 0 }, t0: performance.now(), dur: FADE_MS, ez: ease, done: () => callbacks.current.onSettled?.() });
      } else if (arrive) {
        rising?.rise(ARRIVAL_MS / 1000, 1);
        view.current.flash = 1;
        tween({ flash: 0 }, SPLASH.ms, easeOut);
        tween({ z: stepZoom(step) }, ARRIVAL_MS, ease, () => callbacks.current.onSettled?.());
      }
    };
    const slow = setTimeout(settle, 1500);
    photoFor(CAVE_VIEW.src);
    photoFor(EXIT_VIEW.src);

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
      const { z, k, mix, ep, ek, surf } = view.current;
      const cave = photoFor(CAVE_VIEW.src);
      const exit = photoFor(EXIT_VIEW.src);
      // The cave, its light growing a little with each step.
      if (mix < 1 && cave.complete && cave.naturalWidth) {
        const fr = frameOf(w, h, tunnelCamera(w, z), CAVE_VIEW);
        c.drawImage(cave, fr.x, fr.y, CAVE_VIEW.w * fr.scale, CAVE_VIEW.h * fr.scale);
        const [lx, ly] = onScreen(fr, ...CAVE_VIEW.light);
        c.save();
        c.globalCompositeOperation = "lighter";
        glow(c, lx, ly, (110 + k * 50) * fr.scale, "140,220,255", 0.06 + k * 0.02);
        glow(c, lx, ly, (40 + k * 16) * fr.scale, "220,248,255", 0.05 + k * 0.015);
        c.restore();
      }
      // The exit, looking up at the light on the water, which floods out as you rise through it.
      if (mix > 0 && exit.complete && exit.naturalWidth) {
        const fr = frameOf(w, h, between(exitCamera(w, ep), SURFACE_CAMERA, surf), EXIT_VIEW);
        c.save();
        c.globalAlpha = mix;
        c.drawImage(exit, fr.x, fr.y, EXIT_VIEW.w * fr.scale, EXIT_VIEW.h * fr.scale);
        const [lx, ly] = onScreen(fr, ...EXIT_VIEW.light);
        c.globalCompositeOperation = "lighter";
        glow(c, lx, ly, 300 * fr.scale * (1 + ek * 1.5), "190,235,255", (0.1 + 0.5 * ek) * mix);
        c.restore();
      }
      rising?.draw(c, w, h, dt);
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

  // A new step: swim on toward the light. The last one, after payment, fades to the cave's exit,
  // even when its page is the first one opened (coming back from payment).
  const first = useRef(true);
  useEffect(() => {
    const firstRun = first.current;
    first.current = false;
    if (surface) return;
    if (atExit(step)) {
      if (view.current.mix >= 1) return;
      tween({ mix: 1 }, 1800);
      tween({ ep: 1 }, 4200);
      return;
    }
    if (firstRun) return;
    if (view.current.mix > 0) tween({ mix: 0, ep: 0 }, 1200);
    tween({ z: stepZoom(step), k: lightAt(step) }, 2400);
  }, [step, surface]);

  // Through the light at the cave's exit, until the screen is white.
  useEffect(() => {
    if (!surface) return;
    view.current.flashCol = "255,246,236";
    tween({ ek: 1 }, 2600, easeIn);
    tween({ surf: 1 }, 2600, easeIn, () => tween({ flash: 1 }, 500, ease, () => callbacks.current.onSurfaced?.()));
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
export function TunnelPage({ step, progress, wide = false, fadeToExit = false, preview = false, edit = null, children }: {
  step: TunnelStep;
  progress?: React.ReactNode;
  wide?: boolean;
  /** Back from payment: fade from the cave to its exit. */
  fadeToExit?: boolean;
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
  const pane = useRef<HTMLElement>(null);
  useKeptAnswers(pane, step, !preview);
  return (
    <div className="lc-tunnel">
      <TunnelScene step={step} arrive={dived} fadeToExit={fadeToExit} onSettled={() => setShown(true)} />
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
 * The end of registering, over the Members home: through the light at the end of the tunnel, the
 * white fades into "Welcome to Limicon" over the knot in its twinkling stars, which gives way to the Members area after a
 * few seconds. Then `onDone` runs, and the welcome tour can open.
 */
export function Arrival({ title, onDone }: { title: string; onDone: () => void }) {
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
        <TunnelScene step="connect" surface onSurfaced={() => setPhase("hello")} />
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
