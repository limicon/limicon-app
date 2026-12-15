import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { PlainText } from "~/components/plain-text";
import { glow, light, sparkle, star4 } from "~/components/star-light";
import {
  BOTTLE_SPOTS,
  DOCK_PHOTO,
  frameOf,
  homeCamera,
  LIMICON_SPOT,
  onScreen,
  PAPER,
  SIGN_BOARD,
  signMode,
  signPlace,
  type Frame,
} from "~/lib/dock";
import type { Section } from "~/lib/site-pages";

type DockSection = Extract<Section, { type: "dock" }>;

/** Where registering starts. The dive into the cave will begin here. */
const REGISTER = "/tickets";

/**
 * The home page's welcome: the dock at night, filling the screen. Visitors carry a light that
 * shows the photo around it, while the moon, LIMICON, the bottles and the sign glow on their own.
 * The sign's words shrink to fit it, down to a size that's still easy to read, and then scroll,
 * so whatever admins write never breaks the layout. A bottle opens its message on a sheet of paper
 * held out over a dark veil. LIMICON is the way in to register.
 */
export function DockScene({ section }: { section: DockSection }) {
  const wrap = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const limi = useRef<HTMLAnchorElement>(null);
  const bottleEls = useRef<(HTMLButtonElement | null)[]>([]);
  const sign = useRef<HTMLDivElement>(null);
  const signBody = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<number[]>([]);
  const readRef = useRef(read);
  readRef.current = read;
  const [open, setOpen] = useState<number | null>(null);
  const [hintGone, setHintGone] = useState(false);
  const ripples = useRef<{ x: number; y: number; t0: number }[]>([]);
  const clock = useRef(0);
  const frameRef = useRef<Frame | null>(null);
  const limiHover = useRef(0);
  const fitKey = useRef("");

  // The sign's words take the largest size that fits, never smaller than is comfortable to read;
  // past that the sign scrolls.
  const fitSign = useCallback(() => {
    const sg = sign.current;
    const body = signBody.current;
    if (!sg || !body || !sg.offsetWidth) return;
    const photo = !sg.classList.contains("lc-panel");
    const max = photo ? Math.min(21, sg.clientWidth / 26) : 16;
    const min = photo ? 11.5 : 14.5;
    let size = max;
    sg.style.fontSize = `${size}px`;
    while (size > min && body.scrollHeight > body.clientHeight + 1) {
      size -= 0.5;
      sg.style.fontSize = `${size}px`;
    }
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
    const mask = document.createElement("canvas");
    const m = mask.getContext("2d")!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const photo = new Image();
    let ready = false;
    photo.onload = () => (ready = true);
    photo.src = DOCK_PHOTO.src;
    const glitter = Array.from({ length: 40 }, () => ({
      x: Math.random(), y: Math.random(), v: 0.004 + Math.random() * 0.012, r: 0.8 + Math.random() * 2.6, ph: Math.random() * Math.PI * 2, sp: 0.8 + Math.random() * 2.6,
    }));
    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 1.5);
      w = el.clientWidth;
      h = el.clientHeight;
      for (const k of [cv, mask]) {
        k.width = Math.round(w * dpr);
        k.height = Math.round(h * dpr);
      }
      fitKey.current = "";
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);

    // Lets the photo through a mask: ellipses [x, y, rx, ry, strength], or rectangles with "rect" last.
    const shine = (fr: Frame, spots: [number, number, number, number, number, ("rect" | undefined)?][]) => {
      m.setTransform(1, 0, 0, 1, 0, 0);
      m.clearRect(0, 0, mask.width, mask.height);
      m.setTransform(dpr, 0, 0, dpr, 0, 0);
      m.globalCompositeOperation = "lighter";
      for (const [x, y, rx, ry, a, kind] of spots) {
        if (a <= 0) continue;
        const [sx, sy] = onScreen(fr, x, y);
        if (kind === "rect") {
          m.fillStyle = `rgba(0,0,0,${a})`;
          m.fillRect(sx, sy, rx * fr.scale, ry * fr.scale);
          continue;
        }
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
      m.globalCompositeOperation = "source-in";
      m.drawImage(photo, fr.x, fr.y, DOCK_PHOTO.w * fr.scale, DOCK_PHOTO.h * fr.scale);
      m.globalCompositeOperation = "source-over";
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(mask, 0, 0);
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
      const fr = frameOf(w, h, homeCamera(mode, w, h));
      frameRef.current = fr;
      const box = el.getBoundingClientRect();
      // Until the visitor moves, the light wanders the dock on its own.
      if (!light.moved && !reduce && !document.querySelector(".lc-paper")) {
        light.x = box.left + w * 0.5 + Math.sin(t * 0.45) * w * 0.26;
        light.y = box.top + h * 0.55 + Math.sin(t * 0.7) * h * 0.16;
        light.active = box.bottom > 0;
        if (Math.random() < 0.4) sparkle(light.x, light.y, 1);
      }
      limiHover.current += ((limi.current?.matches(":hover, :focus-visible") ? 1 : 0) - limiHover.current) * Math.min(1, dt * 6);
      const hv = limiHover.current;

      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#050817";
      c.fillRect(0, 0, w, h);
      if (ready) {
        c.drawImage(photo, fr.x, fr.y, DOCK_PHOTO.w * fr.scale, DOCK_PHOTO.h * fr.scale);
        // The night: darker away from the visitor's light, which is twice Mockup 2's size.
        const px = light.x - box.left;
        const py = light.y - box.top;
        const radius = Math.min(w, h) * 0.4;
        const g = c.createRadialGradient(px, py, 0, px, py, radius);
        g.addColorStop(0, "rgba(1,3,8,0)");
        g.addColorStop(0.4, "rgba(1,3,8,0.27)");
        g.addColorStop(1, "rgba(1,3,8,0.9)");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        const pulse = 0.85 + 0.15 * Math.sin(t * 1.3);
        const isRead = readRef.current;
        shine(fr, [
          [1403, 378, 230, 62, 0.95 * pulse], [1405, 468, 190, 120, (0.55 + 0.3 * hv) * pulse], // LIMICON and the cave mouth
          [911, 88, 78, 78, 0.95], [905, 500, 46, 230, 0.35], // the moon and its path on the water
          ...BOTTLE_SPOTS.map((b, i): [number, number, number, number, number] => [b.x, b.y - 6, 62, 70, isRead.includes(i) ? 0.5 : 0.75]),
          // The sign's paper glows most, its wooden frame and post less, a little under the dock.
          // Overlapping spots add up (the board and paper make 0.8). The dock narrows past x 1540,
          // and it lights the foot of the post.
          [...SIGN_BOARD, 0.43, "rect"], [120, 155, 650, 415, 0.37, "rect"], // the sign's wood, then its paper
          [420, 35, 90, 78, 0.43, "rect"], [420, 619, 90, 136, 0.43, "rect"], // its post
          [0, 755, 1540, 28, 0.65, "rect"], [0, 783, 1670, 159, 0.65, "rect"], // the dock
        ]);
        c.save();
        c.globalCompositeOperation = "lighter";
        {
          const [x, y] = onScreen(fr, 1403, 378);
          glow(c, x, y, 230 * fr.scale, "40,220,210", (0.12 + 0.08 * hv) * pulse);
        }
        {
          const [x, y] = onScreen(fr, 1405, 478);
          const s = fr.scale;
          const b = (0.9 + 0.1 * Math.sin(t * 1.2)) * (1 + 0.25 * hv);
          c.save();
          c.translate(x, y);
          c.scale(1, 0.6);
          glow(c, 0, 0, 170 * s, "255,180,110", 0.14 * b);
          glow(c, 0, 0, 60 * s, "255,235,200", 0.16 * b);
          c.restore();
          for (const gl of glitter) {
            const gx = x + (gl.x - 0.5) * 220 * s;
            const gy = y + (gl.y - 0.5) * 100 * s - ((t * gl.v * 60) % 1) * 20 * s;
            const a = Math.max(0, Math.sin(t * gl.sp + gl.ph));
            if (a < 0.1) continue;
            glow(c, gx, gy, gl.r * 2, "255,220,170", a * 0.2);
            if (gl.r > 2.9 && a > 0.92) {
              c.fillStyle = `rgba(255,250,230,${a})`;
              star4(c, gx, gy, gl.r * 2, t * 0.5 + gl.ph);
            }
          }
        }
        {
          const [x, y] = onScreen(fr, 911, 88);
          glow(c, x, y, 150 * fr.scale, "210,225,255", 0.16);
        }
        BOTTLE_SPOTS.forEach((b, i) => {
          const [x, y] = onScreen(fr, b.cork[0], b.cork[1]);
          glow(c, x, y, Math.max(12, 30 * fr.scale), "255,225,160", isRead.includes(i) ? 0.2 : 0.4 + 0.25 * Math.sin(t * 2 + b.x));
        });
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
            c.strokeStyle = `rgba(170,240,240,${0.4 * (1 - age / 3)})`;
            c.lineWidth = 1.3;
            c.beginPath();
            c.ellipse(x, y, radius, radius * 0.3, 0, 0, Math.PI * 2);
            c.stroke();
          }
        }
        c.restore();
      }

      // What visitors can click, where the photo puts it.
      {
        const [x, y] = onScreen(fr, LIMICON_SPOT.x, LIMICON_SPOT.y);
        place(limi.current, x, y, LIMICON_SPOT.w * fr.scale, LIMICON_SPOT.h * fr.scale);
      }
      BOTTLE_SPOTS.forEach((b, i) => {
        const [x, y] = onScreen(fr, b.x, b.y);
        place(bottleEls.current[i] ?? null, x, y, Math.max(44, b.w * fr.scale), Math.max(44, b.h * fr.scale));
      });
      const sp = signPlace(fr, mode, w, h);
      const key = JSON.stringify(sp, (_, v) => (typeof v === "number" ? Math.round(v) : v));
      if (key !== fitKey.current && sign.current) {
        fitKey.current = key;
        const s = sign.current.style;
        sign.current.classList.toggle("lc-panel", sp.mode !== "photo");
        s.left = `${sp.left}px`;
        s.width = `${sp.width}px`;
        s.top = sp.mode === "tall" ? "" : `${sp.top}px`;
        s.bottom = sp.mode === "tall" ? `${sp.bottom}px` : "";
        s.height = sp.mode === "photo" ? `${sp.height}px` : "";
        s.maxHeight = sp.mode === "photo" ? "" : `${sp.maxHeight}px`;
        s.minHeight = sp.mode === "side" ? `${sp.minHeight}px` : "";
        fitSign();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [fitSign]);

  // The hint about the light fades a little after the visitor first moves it.
  useEffect(() => {
    const onMove = () => setTimeout(() => setHintGone(true), 2500);
    addEventListener("pointermove", onMove, { once: true });
    return () => removeEventListener("pointermove", onMove);
  }, []);

  const openBottle = async (i: number) => {
    const fr = frameRef.current;
    const box = wrap.current?.getBoundingClientRect();
    const spot = BOTTLE_SPOTS[i]!;
    if (fr && box) {
      ripples.current.push({ x: spot.x, y: spot.y + 30, t0: clock.current });
      const [cx, cy] = onScreen(fr, spot.cork[0], spot.cork[1]);
      sparkle(box.left + cx, box.top + cy + 20, 14, { v: 120, vy: -60, g: 120, col: "190,245,245" });
      setTimeout(() => sparkle(box.left + cx, box.top + cy, 16, { v: 170, vy: -50 }), 300);
    }
    await Promise.all([new Promise((r) => setTimeout(r, 550)), paperReady()]);
    setRead((r) => (r.includes(i) ? r : [...r, i]));
    setOpen(i);
  };

  return (
    <section ref={wrap} aria-label="Welcome to Limicon" data-starlight className="lc-dock">
      <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
      <Link ref={limi} to={REGISTER} className="lc-on lc-limi" aria-label="Dive in to register">
        <span className="lc-q" aria-hidden>Dive in to register</span>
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
          {i === 0 && read.length === 0 && (
            <span className="lc-tip" aria-hidden>
              <span className="lc-fine-only">Click</span>
              <span className="lc-touch-only">Tap</span> a bottle to read its message
            </span>
          )}
        </button>
      ))}
      <p className={`lc-hint ${hintGone ? "lc-gone" : ""}`} aria-hidden>Move your light to look around</p>
      <div ref={sign} className="lc-sign" data-no-light>
        <div ref={signBody} className="lc-sign-body" onScroll={fitSignEnd(sign)}>
          <PlainText text={section.sign} />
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
        />
      )}
    </section>
  );
}

/** Marks a scrolled sign as read to its end, which drops the fade at its foot. */
const fitSignEnd = (sign: React.RefObject<HTMLDivElement | null>) => (event: React.UIEvent<HTMLDivElement>) => {
  const body = event.currentTarget;
  sign.current?.classList.toggle("lc-at-end", body.scrollTop + body.clientHeight >= body.scrollHeight - 4);
};

let paperImage: HTMLImageElement | null = null;
/** The paper is a large picture: the first bottle waits for it, up to eight seconds. */
function paperReady(): Promise<void> {
  if (!paperImage) {
    paperImage = new Image();
    paperImage.src = PAPER;
  }
  const img = paperImage;
  if (img.complete && img.naturalWidth) return Promise.resolve();
  return Promise.race([img.decode().catch(() => {}), new Promise<void>((r) => setTimeout(r, 8000))]);
}

/** A bottle's message on a sheet of paper, held out over a dark veil. */
function BottleMessage({ index, bottles, read, onClose, onNext }: {
  index: number;
  bottles: { title: string; message: string }[];
  read: number[];
  onClose: () => void;
  onNext: (index: number) => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const bottle = bottles[index]!;
  const next = bottles.findIndex((_, i) => i !== index && !read.includes(i));
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lc-bottle-title"
      className="lc-paper"
      data-no-light
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="lc-sheet">
        <button ref={close} type="button" className="lc-toss" aria-label="Put the message away" onClick={onClose}>×</button>
        <div className="lc-words">
          <p className="lc-eyebrow">A message in a bottle · {index + 1} of {bottles.length}</p>
          <h2 id="lc-bottle-title">{bottle.title}</h2>
          <PlainText text={bottle.message} />
          <div className="lc-row">
            {next >= 0 && (
              <button type="button" className="lc-btn lc-btn-ghost" onClick={() => onNext(next)}>Next bottle</button>
            )}
            <Link to={REGISTER} className="lc-btn lc-btn-gold">Dive in</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
