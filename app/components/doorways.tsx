import { useLayoutEffect, useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router";

import { DOOR_PHOTO, DOORS, doorLayout, type DoorKey } from "~/lib/immersive";

export type Door = { to: string; news: number; closed?: string };

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Immersive's Members home: the cliff of glowing doorways, each one a main page. A doorway with
 * something new for the member glows and shows how much; one that isn't open yet stays dark and
 * says why. Going through one zooms the photo toward it on the way.
 */
export function Doorways({ doors }: { doors: Record<DoorKey, Door> }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [through, setThrough] = useState<{ x: number; y: number } | null>(null);
  const navigate = useNavigate();
  useLayoutEffect(() => {
    const measure = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const layout = size && doorLayout(size.width, size.height);

  const enter = (event: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0 || reducedMotion() || !layout) return;
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    setThrough({ x: box.left + box.width / 2 - layout.photo.left, y: box.top + box.height / 2 - layout.photo.top });
    setTimeout(() => void navigate(to), 420);
  };

  return (
    <div className="mem-doors">
      {layout && (
        <img
          src={DOOR_PHOTO.src}
          alt=""
          aria-hidden="true"
          className={through ? "mem-doors-photo mem-doors-through" : "mem-doors-photo"}
          style={{ ...layout.photo, transformOrigin: through ? `${through.x}px ${through.y}px` : undefined }}
        />
      )}
      {through && <div className="mem-doors-flash" aria-hidden="true" />}
      <nav aria-label="Doorways">
        {layout &&
          DOORS.map((door) => {
            const { to, news, closed } = doors[door.key];
            const place = layout.doors[door.key];
            // `left` is a doorway's middle. One can start past the window's left edge; its label then starts inside it.
            const style = { left: place.left, top: place.top, width: place.width, height: place.height, "--tag-left": `${Math.max(0, 8 - (place.left - place.width / 2))}px` } as React.CSSProperties;
            const end = size && place.left > size.width * 0.75 ? " mem-door-tag-end" : size && place.left < 100 ? " mem-door-tag-start" : "";
            const className = `mem-door${door.tone === "cool" ? " mem-door-cool" : ""}${news > 0 && !closed ? " mem-door-calling" : ""}${end}`;
            if (closed) {
              return (
                <span key={door.key} data-tour={door.key} aria-disabled="true" title={closed} className={`${className} mem-door-closed`} style={style}>
                  <span className="mem-door-tag">
                    {door.label}
                    <span className="sr-only"> ({closed})</span>
                  </span>
                </span>
              );
            }
            return (
              <Link
                key={door.key}
                data-tour={door.key}
                to={to}
                className={className}
                style={style}
                aria-label={news > 0 ? `${door.label}, ${news} new` : door.label}
                onClick={(event) => enter(event, to)}
              >
                <span className="mem-door-halo" />
                {news > 0 ? <span className="mem-door-lit" /> : <span className="mem-door-shade" />}
                <span className="mem-door-ring" />
                {news > 0 && <span className="mem-door-badge">{news}</span>}
                <span className="mem-door-tag" aria-hidden="true">{door.label}</span>
              </Link>
            );
          })}
      </nav>
    </div>
  );
}
