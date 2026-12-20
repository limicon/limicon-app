/**
 * Undo and redo for an editor that keeps its whole document as one value (the page editor).
 *
 * Most changes are steps of their own (`record`). A gesture that changes the document many times,
 * such as dragging or typing, shows each change with `preview` and becomes one step when it
 * ends (`settle`), so undo takes back the whole drag or burst of typing.
 */
export type History<T> = {
  past: T[];
  present: T;
  future: T[];
  /** The document before the gesture under way, if one is. */
  base: T | null;
};

/** How many steps back undo can go. */
export const HISTORY_LIMIT = 100;

export function startHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], base: null };
}

const push = <T>(past: T[], value: T) => [...past, value].slice(-HISTORY_LIMIT);

/** A change that's a step of its own. Ends any gesture under way first. */
export function record<T>(h: History<T>, next: T): History<T> {
  const settled = settle(h);
  if (Object.is(next, settled.present)) return settled;
  return { past: push(settled.past, settled.present), present: next, future: [], base: null };
}

/** A change during a gesture, shown now and kept as one step with the rest of the gesture. */
export function preview<T>(h: History<T>, next: T): History<T> {
  return { ...h, present: next, base: h.base ?? h.present };
}

/** Ends a gesture, making its changes one step. */
export function settle<T>(h: History<T>): History<T> {
  if (h.base === null) return h;
  if (Object.is(h.base, h.present)) return { ...h, base: null };
  return { past: push(h.past, h.base), present: h.present, future: [], base: null };
}

export function undo<T>(h: History<T>): History<T> {
  const s = settle(h);
  const previous = s.past.at(-1);
  if (previous === undefined) return s;
  return { past: s.past.slice(0, -1), present: previous, future: [s.present, ...s.future], base: null };
}

export function redo<T>(h: History<T>): History<T> {
  const s = settle(h);
  const [next, ...rest] = s.future;
  if (next === undefined) return s;
  return { past: push(s.past, s.present), present: next, future: rest, base: null };
}

export const canUndo = (h: History<unknown>) => h.past.length > 0 || (h.base !== null && !Object.is(h.base, h.present));
export const canRedo = (h: History<unknown>) => h.future.length > 0;
