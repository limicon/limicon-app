import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Link } from "react-router";

import { columns, hiddenWidgets, moveWidget, WIDGETS, type WidgetIcon, type WidgetKey } from "~/lib/dashboard";

const ICON_PATHS: Record<WidgetIcon, React.ReactNode> = {
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  play: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l6-3.5z" /></>,
  at: <><circle cx="12" cy="12" r="3.8" /><path d="M15.8 12v1.6a2.6 2.6 0 0 0 5.2 0V12a9 9 0 1 0-3.6 7.2" /></>,
  houses: <path d="M3 20v-8l5-4 5 4v8M13 20v-5l4-3 4 3v5M2 20h20" />,
  people: <><circle cx="9" cy="8" r="3.2" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c.8-3.6 3.2-5.5 6-5.5s5.2 1.9 6 5.5M15 14.6c2.6-.3 4.8 1.4 5.6 4.4" /></>,
  scroll: <path d="M7 4h11a2 2 0 0 1 2 2v1h-4M7 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7M11 9h5M11 13h5" />,
  feedback: <path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9M12 3c-2.6 2.6-3.8 5.6-3.8 9s1.2 6.4 3.8 9" /></>,
};

function Dot({ icon }: { icon: WidgetIcon }) {
  return (
    <span className="mem-dot" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[icon]}</svg>
    </span>
  );
}

/** One line in a widget: what it is, and when, leading to the exact post, session or person. */
export type WidgetItem = { id: string; text: React.ReactNode; when: string; href: string };

/**
 * A widget: a glass box with a colored icon, a title and a count, listing its newest items. Wide
 * ones lay their items side by side, so they're short.
 */
export function Widget({ title, icon, color, items, badge, wide, invite, more, empty = "Nothing new since your last visit." }: {
  title: string;
  icon: WidgetIcon;
  color: string;
  items: WidgetItem[];
  badge?: string;
  wide?: boolean;
  invite?: boolean;
  more?: { text: string; href: string };
  empty?: string;
}) {
  return (
    <section className={`mem-w ${wide ? "mem-w-wide" : ""} ${invite ? "mem-w-invite" : ""}`} style={{ "--k": color } as React.CSSProperties} aria-label={title}>
      <h2>
        <Dot icon={icon} />
        <span className="mem-w-t">{title}</span>
        {(badge || items.length > 0) && <span className={`mem-n ${badge ? "mem-n-soft" : ""}`}>{badge ?? `${items.length} new`}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="mem-w-empty">{empty}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <Link to={item.href} className="mem-w-i">
                {item.text}
                <span className="mem-when">{item.when}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {more && <Link to={more.href} className="mem-w-more">{more.text}</Link>}
    </section>
  );
}

/** The widgets that are the member's to arrange, in two columns read across. */
export function WidgetColumns({ order, render }: { order: WidgetKey[]; render: (key: WidgetKey) => React.ReactNode }) {
  const [left, right] = columns(order);
  return (
    <div className="mem-cols">
      <div>{left.map((key) => <div key={key}>{render(key)}</div>)}</div>
      <div>{right.map((key) => <div key={key}>{render(key)}</div>)}</div>
    </div>
  );
}

/**
 * Edit dashboard: each widget as a dashed title to drag (or move with the arrow keys) and hide,
 * with the hidden ones listed A to Z on the right to add back. Limicon Updates and the network map
 * stay put.
 */
export function DashboardEditor({ order, onChange }: { order: WidgetKey[]; onChange: (order: WidgetKey[]) => void }) {
  const [dragging, setDragging] = useState<WidgetKey | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const hidden = hiddenWidgets(order);
  const focusLater = (key: WidgetKey) => requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-w="${key}"]`)?.focus());

  const onKey = (key: WidgetKey) => (event: KeyboardEvent) => {
    // Two columns read across, so up and down move two places.
    const by = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 } as Record<string, number>)[event.key];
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
        <div className="mem-wg mem-wg-fixed" style={{ "--k": "#c7862c" } as React.CSSProperties}><Dot icon="scroll" />Limicon Updates<small>Always at the top</small></div>
        <div ref={grid} className="mem-wg-grid" role="list" aria-label="Your dashboard widgets" onPointerMove={onMove} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)} onPointerLeave={() => setDragging(null)}>
          {order.map((key) => (
            <div
              key={key}
              role="listitem"
              tabIndex={0}
              data-w={key}
              className={`mem-wg ${dragging === key ? "mem-wg-dragging" : ""}`}
              style={{ "--k": WIDGETS[key].color } as React.CSSProperties}
              aria-label={`${WIDGETS[key].title}. Drag, or use the arrow keys, to move it.`}
              onKeyDown={onKey(key)}
              onPointerDown={(event) => {
                if ((event.target as HTMLElement).closest("button")) return;
                event.currentTarget.releasePointerCapture?.(event.pointerId);
                setDragging(key);
              }}
            >
              <Dot icon={WIDGETS[key].icon} />
              {WIDGETS[key].title}
              <button type="button" className="mem-wg-hide" aria-label={`Hide ${WIDGETS[key].title}`} onClick={() => onChange(order.filter((k) => k !== key))}>Hide</button>
            </div>
          ))}
        </div>
        <div className="mem-wg mem-wg-fixed" style={{ "--k": "#3d7a8a" } as React.CSSProperties}><Dot icon="globe" />Network map<small>Always at the bottom</small></div>
      </div>
      <aside className="mem-add" aria-label="Add a widget">
        <h2>Click to add a widget to your dashboard</h2>
        {hidden.length === 0 ? (
          <p>Every widget is on your dashboard. Hide one to see it here.</p>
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

export { Dot };
