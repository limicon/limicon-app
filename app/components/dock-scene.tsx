import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import { EditableLine, EditablePlain } from "~/components/edit-in-place";
import { PlainText } from "~/components/plain-text";
import { glow, light, sparkle, star4 } from "~/components/star-light";
import {
  between,
  dockView,
  frameOf,
  homeCamera,
  onScreen,
  PAPER,
  signMode,
  signPlace,
  WIDE_VIEW,
  type DockView,
  type Frame,
  type LitSpot,
} from "~/lib/dock";
import { BOTTLE_MESSAGE_MAX, BOTTLE_TITLE_MAX, SIGN_MAX, type DockBottle, type Section } from "~/lib/site-pages";

type DockSection = Extract<Section, { type: "dock" }>;

/** The page editor's hold on the dock: its words change in place, and nothing dives. */
export type DockEditing = {
  onSign: (text: string) => void;
  onBottle: (index: number, patch: Partial<DockBottle>) => void;
};

/** Where registering starts, in the tunnel under the cave mouth. */
const REGISTER = "/tickets";

/** Asks the dock on this page, if there is one, to dive in to register: the menu's Register sends it. */
export const DIVE_EVENT = "lc-dive";

/** The dive's two parts: rushing toward LIMICON, then plunging into the cave mouth below it. */
const DIVE_MS = [2000, 500] as const;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** LIMICON's glass lettering, top to bottom: the stops of app.css's .lc-wordmark. */
const WORDMARK_GLASS = [
  [0, "#f6fffe"], [0.3, "#dcfffb"], [0.47, "#a6f4ec"], [0.49, "#1d6f6c"], [0.58, "#3fb3ab"], [0.78, "#cbfbf6"], [1, "#a6f4ec"],
] as const;

/** Whether a click on a link should open it as usual: in a new tab or window, say. */
const plainClick = (e: React.MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/**
 * The home page's welcome: the dock at night, filling the screen. Visitors carry a light that
 * shows the photo around it, while the moon, LIMICON, the bottles and the sign glow on their own.
 * The sign's words shrink to fit it, down to a size that's still easy to read, and then scroll,
 * so whatever admins write never breaks the layout. A bottle opens its message on a sheet of paper
 * held out over a dark veil. LIMICON is the way in to register: the dive rushes toward it and
 * plunges through the cave mouth into the water, then registration opens in the tunnel.
 */
export function DockScene({ section, editing }: { section: DockSection; editing?: DockEditing }) {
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
  const viewRef = useRef<DockView>(WIDE_VIEW);
  const limiHover = useRef(0);
  const fitKey = useRef("");
  const flash = useRef<HTMLDivElement>(null);
  const diveStart = useRef<number | null>(null);
  const [diving, setDiving] = useState(false);
  const navigate = useNavigate();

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
    // Each view's photo loads when a screen first needs it: a phone turned sideways fetches the wide one.
    const photos = new Map<string, HTMLImageElement>();
    const photoOf = (src: string) => {
      let img = photos.get(src);
      if (!img) {
        img = new Image();
        img.src = src;
        photos.set(src, img);
      }
      return img;
    };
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
    const shine = (fr: Frame, photo: HTMLImageElement, view: DockView, spots: readonly LitSpot[]) => {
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
      m.drawImage(photo, fr.x, fr.y, view.photo.w * fr.scale, view.photo.h * fr.scale);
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
      const view = dockView(w, h);
      viewRef.current = view;
      const photo = photoOf(view.photo.src);
      const ready = photo.complete && photo.naturalWidth > 0;
      // The tall photo has no sign of its own, so its sign is always the panel along the bottom.
      const mode = view.home ? "tall" : signMode(w, h);
      // Diving: toward LIMICON while the night lifts, then through the cave mouth.
      let cam = view.home ?? homeCamera(mode, w, h);
      let dark = 0.9;
      let reach = 0.4;
      if (diveStart.current !== null) {
        const ms = now - diveStart.current;
        const p1 = smooth(Math.min(1, ms / DIVE_MS[0]));
        const p2 = Math.max(0, Math.min(1, (ms - DIVE_MS[0]) / DIVE_MS[1]));
        cam = p2 > 0 ? between(view.dive[0], view.dive[1], p2 * p2 * p2) : between(cam, view.dive[0], p1);
        dark = 0.9 - 0.35 * p1 - 0.55 * p2;
        reach = 0.4 + 0.3 * p1;
        if (flash.current) flash.current.style.opacity = String(p2);
      }
      const fr = frameOf(w, h, cam, view.photo);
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
        c.drawImage(photo, fr.x, fr.y, view.photo.w * fr.scale, view.photo.h * fr.scale);
        // The night: darker away from the visitor's light, which is twice Mockup 2's size.
        const px = light.x - box.left;
        const py = light.y - box.top;
        const radius = Math.min(w, h) * reach;
        const g = c.createRadialGradient(px, py, 0, px, py, radius);
        g.addColorStop(0, "rgba(1,3,8,0)");
        g.addColorStop(0.4, `rgba(1,3,8,${dark * 0.3})`);
        g.addColorStop(1, `rgba(1,3,8,${dark})`);
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        const pulse = 0.85 + 0.15 * Math.sin(t * 1.3);
        const isRead = readRef.current;
        const { word, cave, moon, moonPath } = view;
        shine(fr, photo, view, [
          [word.x, word.y, 230, 62, 0.95 * pulse], [cave[0], cave[1] - 10, 190, 120, (0.55 + 0.3 * hv) * pulse], // LIMICON and the cave mouth
          [moon[0], moon[1], moon[2], moon[2], 0.95], [...moonPath, 0.35], // the moon and its path on the water
          ...view.bottles.map((b, i): LitSpot => [b.x, b.y - 6, 62, 70, isRead.includes(i) ? 0.5 : 0.75]),
          ...view.lit,
        ]);
        // Where the photo has no LIMICON painted on, its letters glow above the cave mouth.
        if (word.drawn) {
          const [x, y] = onScreen(fr, word.x, word.y);
          const size = word.size * fr.scale;
          c.save();
          c.font = `${size}px Marcellus, Georgia, serif`;
          c.letterSpacing = `${size * 0.16}px`;
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.shadowColor = `rgba(40,220,210,${0.9 * pulse})`;
          c.shadowBlur = size * (0.5 + 0.3 * hv);
          c.fillStyle = "#c9fffb";
          c.fillText("LIMICON", x, y);
          // The glass lettering the menu and footer share (app.css → .lc-wordmark).
          const glass = c.createLinearGradient(0, y - size * 0.36, 0, y + size * 0.36);
          for (const [at, color] of WORDMARK_GLASS) glass.addColorStop(at, color);
          c.shadowBlur = size * 0.15;
          c.fillStyle = glass;
          c.fillText("LIMICON", x, y);
          c.restore();
        }
        c.save();
        c.globalCompositeOperation = "lighter";
        {
          const [x, y] = onScreen(fr, word.x, word.y);
          glow(c, x, y, 230 * fr.scale, "40,220,210", (0.12 + 0.08 * hv) * pulse);
        }
        {
          const [x, y] = onScreen(fr, cave[0], cave[1]);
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
          const [x, y] = onScreen(fr, moon[0], moon[1]);
          glow(c, x, y, 150 * fr.scale, "210,225,255", 0.16);
        }
        view.bottles.forEach((b, i) => {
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
        const [x, y] = onScreen(fr, view.limicon.x, view.limicon.y);
        place(limi.current, x, y, view.limicon.w * fr.scale, view.limicon.h * fr.scale);
      }
      view.bottles.forEach((b, i) => {
        const [x, y] = onScreen(fr, b.x, b.y);
        place(bottleEls.current[i] ?? null, x, y, Math.max(44, b.w * fr.scale), Math.max(44, b.h * fr.scale));
      });
      // On the tall photo the panel stays below the bottles.
      const sp = signPlace(fr, mode, w, h, view.home ? onScreen(fr, 0, view.bottlesFoot)[1] + 8 : 0);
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

  // Dives in, then opens registration in the tunnel, which carries on from the water's flash.
  const dive = useCallback(() => {
    if (diveStart.current !== null) return;
    setOpen(null);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void navigate(REGISTER, { state: { dived: true } });
      return;
    }
    diveStart.current = performance.now();
    setDiving(true);
    document.documentElement.classList.add("lc-diving");
    setTimeout(() => void navigate(REGISTER, { state: { dived: true } }), DIVE_MS[0] + DIVE_MS[1]);
  }, [navigate]);

  useEffect(() => {
    if (editing) return;
    addEventListener(DIVE_EVENT, dive);
    return () => {
      removeEventListener(DIVE_EVENT, dive);
      document.documentElement.classList.remove("lc-diving");
    };
  }, [dive, editing]);

  const openBottle = async (i: number) => {
    const fr = frameRef.current;
    const box = wrap.current?.getBoundingClientRect();
    const spot = viewRef.current.bottles[i]!;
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
    <section ref={wrap} aria-label="Welcome to Limicon" data-starlight className={`lc-dock ${diving ? "lc-dock-diving" : ""}`}>
      <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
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
        <span className="lc-q" aria-hidden>{editing ? "Visitors dive in here to register" : "Dive in to register"}</span>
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
      <div ref={flash} aria-hidden className="lc-tunnel-flash lc-dive-flash" />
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
        <button ref={close} type="button" className="lc-x lc-x-paper" aria-label="Put the message away" onClick={onClose}>×</button>
        <div className="lc-words">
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
        </div>
      </div>
    </div>
  );
}
