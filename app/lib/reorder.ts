/** Putting a list in the order someone drags it into (components/use-reorder.ts). */

/** The list with the item at `from` moved to `to`, held within the list. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * Whether an item dragged from `from` has gone far enough over the one at `to` to take its place:
 * past its middle, going the way it's going. Trading places any sooner would leave the pointer
 * over the item it just passed, and the two would flicker back and forth when their sizes differ.
 */
export function hasPassed(direction: "row" | "column", from: number, to: number, pointer: { x: number; y: number }, box: Box): boolean {
  const [at, middle] = direction === "row" ? [pointer.x, box.left + box.width / 2] : [pointer.y, box.top + box.height / 2];
  return to > from ? at > middle : at < middle;
}
