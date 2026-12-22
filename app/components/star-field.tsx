import { useEffect, useRef } from "react";

import { glow, star4 } from "~/components/star-light";

/** The knot painting's colors: white, teal, gold, rose and violet. */
const COLORS = ["255,252,240", "160,250,255", "255,214,140", "255,150,140", "200,170,255"];

type Star = { x: number; y: number; r: number; col: string; speed: number; phase: number; bright: boolean };

/**
 * The starry sky the knot painting floats in, which its cut-out picture lost: fine dust that
 * shimmers, and brighter four-pointed stars that twinkle and now and then flare. It fills its
 * parent. With reduced motion the stars hold still.
 */
export function StarField({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stars: Star[] = [];
    let w = 0;
    let h = 0;
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = w * dpr;
      el.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r = Math.random;
      const count = Math.round((w * h) / 1800);
      stars = Array.from({ length: count }, (_, i) => {
        const bright = i % 14 === 0;
        return {
          x: r() * w,
          y: r() * h,
          r: bright ? 1.6 + r() * 2.2 : 0.4 + r() * 0.9,
          col: COLORS[r() < 0.45 ? 0 : 1 + Math.floor(r() * 4)]!,
          speed: 0.6 + r() * 2.2,
          phase: r() * Math.PI * 2,
          bright,
        };
      });
    };
    let frame = 0;
    const draw = (t: number) => {
      const s = t / 1000;
      ctx.clearRect(0, 0, w, h);
      for (const star of stars) {
        const wave = reduce ? 0.7 : 0.5 + 0.5 * Math.sin(s * star.speed + star.phase);
        if (star.bright) {
          // A flare when the twinkle peaks: a halo and a four-pointed glint that grows.
          const flare = Math.pow(wave, 6);
          glow(ctx, star.x, star.y, star.r * (5 + 9 * flare), star.col, 0.35 + 0.55 * wave);
          ctx.fillStyle = `rgba(255,252,240,${0.55 + 0.45 * wave})`;
          star4(ctx, star.x, star.y, star.r * (2.2 + 4 * flare), s * 0.2 + star.phase);
        } else {
          ctx.fillStyle = `rgba(${star.col},${0.15 + 0.85 * wave})`;
          ctx.beginPath();
          ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (!reduce) frame = requestAnimationFrame(draw);
    };
    size();
    frame = requestAnimationFrame(draw);
    const resize = () => {
      size();
      if (reduce) draw(0);
    };
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={canvas} className={className} aria-hidden />;
}
