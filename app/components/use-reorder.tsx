import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { hasPassed } from "~/lib/reorder";

/**
 * Lets people put a list in their own order: drag an item by its handle or, with a mouse, by
 * anywhere on it that isn't a control; or focus its handle and use the arrow keys. `row` lists
 * wrap across lines, as keywords do; `column` lists run down. `onMove` moves an item to another's
 * place. Fingers drag only by the handle, so the rest of the item still scrolls the page. `describe`
 * says where a move puts an item, for lists whose places aren't simply counted.
 */
export function useReorder<L extends HTMLElement>(direction: "row" | "column", count: number, onMove: (from: number, to: number) => void, describe?: (from: number, to: number) => string) {
  const list = useRef<L>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  // The listeners below outlive a render, so they read the latest of each from here.
  const live = useRef({ from: -1, onMove });
  live.current.onMove = onMove;

  const active = dragging !== null;
  useEffect(() => {
    if (!active) return;
    const move = (event: globalThis.PointerEvent) => {
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-reorder]");
      if (!over || !list.current?.contains(over)) return;
      const { from } = live.current;
      const to = Number(over.dataset.reorder);
      if (to === from || !hasPassed(direction, from, to, { x: event.clientX, y: event.clientY }, over.getBoundingClientRect())) return;
      live.current.from = to;
      setDragging(to);
      live.current.onMove(from, to);
    };
    const stop = () => setDragging(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, [active, direction]);

  return {
    list,
    /** Which item is being dragged, by its place in the list. */
    dragging,
    /** For each item, by its place in the list. */
    item: (index: number) => ({
      "data-reorder": index,
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const target = event.target as HTMLElement;
        const byHandle = target.closest("[data-reorder-handle]") !== null;
        if (count < 2 || event.button !== 0 || (!byHandle && (event.pointerType !== "mouse" || target.closest("button, input, textarea, select, a, label")))) return;
        // Keeps the drag from selecting the page's text.
        if (!byHandle) event.preventDefault();
        (event.target as HTMLElement).releasePointerCapture?.(event.pointerId);
        live.current.from = index;
        setDragging(index);
      },
    }),
    /** For each item's handle, a button named for what it moves. */
    handle: (index: number, name: string) => ({
      type: "button" as const,
      "data-reorder-handle": "",
      "aria-label": `Move ${name}`,
      title: "Drag to move, or use the arrow keys",
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        const by = ({ ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 } as Record<string, number>)[event.key];
        if (!by) return;
        event.preventDefault();
        const to = index + by;
        if (to < 0 || to >= count) return;
        onMove(index, to);
        setSaid(`${name}: ${describe ? describe(index, to) : `${to + 1} of ${count}`}`);
        // Moving the item in the page can drop its focus.
        requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-reorder="${to}"] [data-reorder-handle]`)?.focus());
      },
    }),
    /** Tells screen readers where the arrow keys put an item. */
    announcement: <span role="status" className="sr-only">{said}</span>,
  };
}

/** The six dots that say an item can be dragged. */
export function GripDots({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      {[4, 8, 12].flatMap((y) => [6, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" />))}
    </svg>
  );
}
