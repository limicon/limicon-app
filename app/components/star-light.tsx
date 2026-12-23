import { useEffect, useRef } from "react";

/**
 * The light visitors carry on the dock at night: a star in a warm glow that takes the place of
 * the pointer, leaving a trail of sparks. It shines over anything marked `data-starlight`, except
 * where something marked `data-no-light` sits (the sign, a paper scroll, the menu), where the
 * usual pointer is back. The dock's darkness and the night background's pool of light follow it,
 * through `light` and the --lx and --ly properties on the page.
 *
 * One StarLight draws for the whole page; DockScene and night sections share it.
 */
export const light = { x: 0, y: 0, active: false, moved: false, touch: false };

type Spark = { x: number; y: number; vx: number; vy: number; g: number; life: number; max: number; r: number; col: string; star: boolean };
const sparks: Spark[] = [];

/** Sparks at a point on screen, such as where a bottle is opened. */
export function sparkle(x: number, y: number, n = 1, o: { v?: number; vy?: number; g?: number; col?: string; max?: number } = {}) {
  for (let i = 0; i < n; i++) {
    const r = Math.random;
    sparks.push({
      x,
      y,
      vx: (r() - 0.5) * (o.v ?? 30),
      vy: (r() - 0.5) * (o.v ?? 30) + (o.vy ?? -8),
      g: o.g ?? 14,
      life: 0,
      max: o.max ?? 0.6 + r() * 0.9,
      r: 0.7 + r() * 2,
      col: o.col ?? (r() < 0.6 ? "255,220,140" : "255,250,235"),
      star: r() < 0.35,
    });
  }
  if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
}

export function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, a: number) {
  if (r <= 0 || a <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,252,240,${a})`);
  g.addColorStop(0.3, `rgba(${col},${a * 0.55})`);
  g.addColorStop(1, `rgba(${col},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

export function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = rot + (i * Math.PI) / 2;
    const b = a + Math.PI / 4;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(b) * r * 0.22, y + Math.sin(b) * r * 0.22);
  }
  ctx.closePath();
  ctx.fill();
}

const lit = (target: EventTarget | null) => {
  const el = target instanceof Element ? target : null;
  return !!el?.closest("[data-starlight]") && !el.closest("[data-no-light]");
};

export function StarLight() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const root = document.documentElement;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      w = innerWidth;
      h = innerHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    };
    resize();
    let lx = 0;
    let ly = 0;
    const place = (e: PointerEvent) => {
      light.x = e.clientX;
      light.y = e.clientY;
      light.touch = e.pointerType === "touch";
      light.active = lit(e.target);
      root.style.setProperty("--lx", `${e.clientX}px`);
      root.style.setProperty("--ly", `${e.clientY}px`);
    };
    const onMove = (e: PointerEvent) => {
      place(e);
      light.moved = true;
      if (!light.active || light.touch || reduce) return;
      const dx = light.x - lx;
      const dy = light.y - ly;
      if (dx * dx + dy * dy > 36) {
        sparkle(light.x, light.y, 1 + (Math.random() < 0.4 ? 1 : 0));
        lx = light.x;
        ly = light.y;
      }
    };
    const onDown = (e: PointerEvent) => {
      place(e);
      light.moved = true;
      if (light.active && !reduce) sparkle(light.x, light.y, 10, { v: 160 });
    };
    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("pointerdown", onDown, { passive: true });
    addEventListener("resize", resize);

    let last = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i]!;
        p.life += dt;
        if (p.life > p.max) {
          sparks.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += p.g * dt;
        p.vx *= 0.98;
        const a = 1 - p.life / p.max;
        ctx.fillStyle = `rgba(${p.col},${a})`;
        if (p.star) star4(ctx, p.x, p.y, p.r * 2.4 * a + 1, p.life * 3);
        else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * a, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (light.active && !light.touch) {
        // A slow, calm twinkle: a breath every three seconds or so, and a gentle turn.
        const tw = 1 + 0.15 * Math.sin(now * 0.002);
        const turn = now * 0.0004;
        glow(ctx, light.x, light.y, 80 * tw, "255,214,130", 0.9);
        ctx.fillStyle = "rgba(255,253,244,.97)";
        star4(ctx, light.x, light.y, 12 * tw, turn);
        ctx.fillStyle = "rgba(255,230,170,.8)";
        star4(ctx, light.x, light.y, 6, turn + Math.PI / 4);
      }
      ctx.restore();
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    root.classList.add("lc-has-starlight");
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerdown", onDown);
      removeEventListener("resize", resize);
      root.classList.remove("lc-has-starlight");
      light.active = false;
      light.moved = false;
    };
  }, []);
  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 z-[60] h-full w-full" />;
}
