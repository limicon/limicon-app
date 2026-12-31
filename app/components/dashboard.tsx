import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link } from "react-router";

import { ANNOUNCEMENTS, hiddenWidgets, moveWidget, NETWORK_MAP, WIDGETS, type WidgetIcon, type WidgetKey } from "~/lib/dashboard";

const ICON_PATHS: Record<WidgetIcon, ReactNode> = {
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  people: <><circle cx="9" cy="8" r="3.2" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c.8-3.6 3.2-5.5 6-5.5s5.2 1.9 6 5.5M15 14.6c2.6-.3 4.8 1.4 5.6 4.4" /></>,
  scroll: <path d="M7 4h11a2 2 0 0 1 2 2v1h-4M7 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7M11 9h5M11 13h5" />,
  feedback: <path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9M12 3c-2.6 2.6-3.8 5.6-3.8 9s1.2 6.4 3.8 9" /></>,
  notes: <path d="M6 3.5h9l4 4v13H6zM15 3.5v4h4M9 12h7M9 16h5" />,
  stitch: <path d="M20 4 9.5 14.5M20 4c-3-.4-5.6 1-6.4 3.600M4 20c3.600.6 3-3.400 5.500-5.500" />,
};

function Dot({ icon }: { icon: WidgetIcon }) {
  return (
    <span className="mem-dot" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[icon]}</svg>
    </span>
  );
}

/**
 * A box on the dashboard: glass, with a colored icon, a title and sometimes a count.
 */
export function Widget({ title, icon, color, badge, badgeSoft, invite, now, children }: {
  title: string;
  icon: WidgetIcon;
  color: string;
  badge?: string;
  /** A label, such as Coming Soon, rather than a count of what's new. */
  badgeSoft?: boolean;
  invite?: boolean;
  /** The box that sits beside Limicon Announcements where there's room. */
  now?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className={`mem-w ${invite ? "mem-w-invite" : ""} ${now ? "mem-w-now" : ""}`} style={{ "--k": color } as React.CSSProperties} aria-label={title}>
      <h2>
        <Dot icon={icon} />
        <span className="mem-w-t">{title}</span>
        {badge && <span className={`mem-n ${badgeSoft ? "mem-n-soft" : ""}`}>{badge}</span>}
      </h2>
      {children}
    </section>
  );
}

/**
 * A box's items side by side with a line down between them, or under each other with a line across
 * where the box is narrow.
 */
export function Columns({ children }: { children: ReactNode }) {
  return <ul className="mem-split">{children}</ul>;
}

/** One column, headed by a link to the page it's about (or plain words, when that page is closed). */
export function Column({ title, to, count, children }: { title?: string; to?: string; count?: string; children: ReactNode }) {
  return (
    <li>
      {title && (
        <h3>
          {to ? <Link to={to}>{title}</Link> : title}
          {count && <span className="mem-n">{count}</span>}
        </h3>
      )}
      {children}
    </li>
  );
}

/** One line leading to a post, session or person: what it is, and when. */
export function ItemLink({ to, when, children }: { to: string; when?: string; children: ReactNode }) {
  return (
    <Link to={to} className="mem-w-i">
      {children}
      {when && <span className="mem-when">{when}</span>}
    </Link>
  );
}

/** Why moving the right-now box changes nothing on a computer. */
const BESIDE = "Beside Announcements on wide screens";

/**
 * Edit dashboard: each box as a dashed title to drag (or move with the arrow keys) and hide, with
 * the hidden ones listed A to Z on the right to add back. Limicon Announcements and the network map
 * stay put.
 */
export function DashboardEditor({ order, onChange }: { order: WidgetKey[]; onChange: (order: WidgetKey[]) => void }) {
  const [dragging, setDragging] = useState<WidgetKey | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const hidden = hiddenWidgets(order);
  const focusLater = (key: WidgetKey) => requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-w="${key}"]`)?.focus());

  const onKey = (key: WidgetKey) => (event: KeyboardEvent) => {
    const by = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[event.key];
    if (!by || event.target !== event.currentTarget) return;
    event.preventDefault();
    onChange(moveWidget(order, key, by));
    focusLater(key);
  };
  const onMove = (event: PointerEvent) => {
    if (!dragging) return;
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-w]")?.dataset.w as WidgetKey | undefined;
    if (over && over !== dragging) onChange(moveWidget(order, dragging, order.indexOf(over) - order.indexOf(dragging)));
  };

  return (
    <div className="mem-edit">
      <div>
        <div className="mem-wg mem-wg-fixed" style={{ "--k": ANNOUNCEMENTS.color } as React.CSSProperties}><Dot icon={ANNOUNCEMENTS.icon} />{ANNOUNCEMENTS.title}<small>Always at the top</small></div>
        <div ref={grid} className="mem-wg-grid" role="list" aria-label="Your dashboard boxes" onPointerMove={onMove} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)} onPointerLeave={() => setDragging(null)}>
          {order.map((key) => (
            <div
              key={key}
              role="listitem"
              tabIndex={0}
              data-w={key}
              className={`mem-wg ${dragging === key ? "mem-wg-dragging" : ""}`}
              style={{ "--k": WIDGETS[key].color } as React.CSSProperties}
              aria-label={`${WIDGETS[key].title}. Drag, or use the arrow keys, to move it.${key === "now" ? ` ${BESIDE}.` : ""}`}
              onKeyDown={onKey(key)}
              onPointerDown={(event) => {
                if ((event.target as HTMLElement).closest("button")) return;
                event.currentTarget.releasePointerCapture?.(event.pointerId);
                setDragging(key);
              }}
            >
              <Dot icon={WIDGETS[key].icon} />
              {WIDGETS[key].title}
              {key === "now" && <small>{BESIDE}</small>}
              <button type="button" className="mem-wg-hide" aria-label={`Hide ${WIDGETS[key].title}`} onClick={() => onChange(order.filter((k) => k !== key))}>Hide</button>
            </div>
          ))}
        </div>
        <div className="mem-wg mem-wg-fixed" style={{ "--k": NETWORK_MAP.color } as React.CSSProperties}><Dot icon={NETWORK_MAP.icon} />{NETWORK_MAP.title}<small>Always at the bottom</small></div>
      </div>
      <aside className="mem-add" aria-label="Add a box">
        <h2>Click to add a box to your dashboard</h2>
        {hidden.length === 0 ? (
          <p>Every box is on your dashboard. Hide one to see it here.</p>
        ) : (
          <ul>
            {hidden.map((key) => (
              <li key={key}>
                <button type="button" style={{ "--k": WIDGETS[key].color } as React.CSSProperties} onClick={() => { onChange([...order, key]); focusLater(key); }}>
                  <Dot icon={WIDGETS[key].icon} />
                  {WIDGETS[key].title}
                  <span aria-hidden="true">+</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
