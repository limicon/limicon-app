/**
 * Laying out a free-layout section (`type: "canvas"` in site-pages.ts): where each element sits on
 * each screen, snapping while dragging, resizing from a handle, and stacking order. Pure, so the
 * editor and the pages share it and it's tested on its own.
 *
 * Desktop is the layout admins design first, 1000 pixels wide and scaled down on narrower
 * screens. Until tablets get a layout of their own, they show the desktop one scaled. Until phones
 * get one, they show the elements one under another in reading order (`flowOrder`).
 */
import {
  DESIGN_WIDTH,
  newId,
  type Box,
  type CanvasElement,
  type CanvasSection,
  type Device,
  type TextElement,
} from "~/lib/site-pages";

const TABLET_SCALE = DESIGN_WIDTH.tablet / DESIGN_WIDTH.desktop;

export function scaleBox(box: Box, by: number): Box {
  const r = (n: number) => Math.round(n * by * 10) / 10;
  return { x: r(box.x), y: r(box.y), w: r(box.w), h: r(box.h) };
}

/** Whether a device shows the elements stacked rather than placed. */
export function isFlow(section: Pick<CanvasSection, "custom">, device: Device) {
  return device === "mobile" && !section.custom.mobile;
}

/** Where an element sits on a device, or null on phones that stack the elements. */
export function boxFor(element: CanvasElement, section: Pick<CanvasSection, "custom">, device: Device): Box | null {
  if (device === "desktop") return element.at.desktop;
  if (device === "tablet") return (section.custom.tablet && element.at.tablet) || scaleBox(element.at.desktop, TABLET_SCALE);
  if (!section.custom.mobile) return null;
  // Something added on desktop after phones got their own layout starts scaled down to fit.
  return element.at.mobile ?? scaleBox(element.at.desktop, DESIGN_WIDTH.mobile / DESIGN_WIDTH.desktop);
}

/** The section's height on a device, or null on phones that stack the elements. */
export function heightFor(section: Pick<CanvasSection, "custom" | "height">, device: Device): number | null {
  if (device === "desktop") return section.height.desktop;
  if (device === "tablet") return (section.custom.tablet && section.height.tablet) || Math.round(section.height.desktop * TABLET_SCALE);
  return section.custom.mobile ? (section.height.mobile ?? section.height.desktop) : null;
}

/** A text box's font size on a device's layout, in that layout's pixels. */
export function fontSizeFor(element: Pick<TextElement, "size" | "sizeMobile">, device: Device): number {
  // Scaled with the layout, but body text stays at least 14 pixels so it's easy to read.
  if (device === "tablet") return Math.max(Math.round(element.size * TABLET_SCALE * 10) / 10, Math.min(element.size, 14));
  if (device === "mobile") return element.sizeMobile ?? mobileFontSize(element.size);
  return element.size;
}

/** A phone's font size for a desktop size: body text stays, large headings shrink. */
export function mobileFontSize(size: number) {
  return size <= 20 ? size : Math.round(20 + (size - 20) * 0.55);
}

/** Elements in reading order, for phones: top to bottom, then left to right along a row. */
export function flowOrder<T extends { at: { desktop: Box } }>(elements: T[]): T[] {
  return [...elements].sort((a, b) => {
    const ay = a.at.desktop.y, by = b.at.desktop.y;
    // Elements whose tops are within a few pixels count as one row.
    if (Math.abs(ay - by) > 12) return ay - by;
    return a.at.desktop.x - b.at.desktop.x;
  });
}

/** How far below the section's top its lowest element reaches. */
export function contentBottom(boxes: Box[]) {
  return boxes.reduce((most, b) => Math.max(most, b.y + b.h), 0);
}

/**
 * Gives a device a layout of its own, starting from what it shows now. For tablets that's the
 * desktop layout scaled; for phones it's where each element sits in the stacked layout, which
 * the editor measures and passes as `measured` (element id → box, and the stack's height).
 */
export function customize(section: CanvasSection, device: "tablet" | "mobile", measured?: { boxes: Record<string, Box>; height: number }): CanvasSection {
  if (device === "tablet") {
    return {
      ...section,
      custom: { ...section.custom, tablet: true },
      height: { ...section.height, tablet: heightFor(section, "tablet") },
      elements: section.elements.map((e) => ({ ...e, at: { ...e.at, tablet: boxFor(e, section, "tablet") } })),
    };
  }
  const width = DESIGN_WIDTH.mobile;
  let y = 24;
  const stacked: Record<string, Box> = {};
  // Without measurements, stack each element at its desktop proportions.
  for (const e of flowOrder(section.elements)) {
    const d = e.at.desktop;
    const w = width - 32;
    const h = e.kind === "text" ? d.h : Math.round((d.h * w) / Math.max(d.w, 1));
    stacked[e.id] = { x: 16, y, w, h };
    y += h + 16;
  }
  const boxes = measured?.boxes ?? stacked;
  return {
    ...section,
    custom: { ...section.custom, mobile: true },
    height: { ...section.height, mobile: Math.max(80, Math.round(measured?.height ?? y + 8)) },
    elements: section.elements.map((e) => ({ ...e, at: { ...e.at, mobile: boxes[e.id] ?? stacked[e.id]! } })),
  };
}

/** Sends a device back to following the desktop layout. */
export function uncustomize(section: CanvasSection, device: "tablet" | "mobile"): CanvasSection {
  return {
    ...section,
    custom: { ...section.custom, [device]: false },
    height: { ...section.height, [device]: null },
    elements: section.elements.map((e) => ({ ...e, at: { ...e.at, [device]: null } })),
  };
}

/**
 * Adds an element to a section. Devices with layouts of their own get it too: tablets where
 * desktop has it, scaled, and phones below everything else, as wide as the screen allows.
 */
export function addElement(section: CanvasSection, element: CanvasElement): CanvasSection {
  let added = element;
  let height = section.height;
  const d = element.at.desktop;
  if (section.custom.tablet && !added.at.tablet) {
    const box = scaleBox(d, TABLET_SCALE);
    added = { ...added, at: { ...added.at, tablet: box } };
    height = { ...height, tablet: Math.max(heightFor(section, "tablet") ?? 0, Math.ceil(box.y + box.h + 8)) };
  }
  if (section.custom.mobile && !added.at.mobile) {
    const bottom = contentBottom(section.elements.map((e) => boxFor(e, section, "mobile")!));
    const room = DESIGN_WIDTH.mobile - 32;
    const w = added.kind === "text" ? room : Math.min(room, d.w);
    const box = { x: 16, y: Math.round(bottom + 16), w, h: added.kind === "text" ? d.h : Math.round((d.h * w) / Math.max(d.w, 1)) };
    added = { ...added, at: { ...added.at, mobile: box } };
    height = { ...height, mobile: Math.max(heightFor(section, "mobile") ?? 0, box.y + box.h + 24) };
  }
  return { ...section, height, elements: [...section.elements, added] };
}

/** Sets an element's box on a device, and makes the section tall enough to hold it. */
export function placeElement(section: CanvasSection, device: Device, id: string, box: Box): CanvasSection {
  const elements = section.elements.map((e) => (e.id === id ? { ...e, at: { ...e.at, [device]: box } } : e));
  const height = heightFor(section, device) ?? 0;
  const needed = Math.ceil(box.y + box.h + 8);
  return { ...section, elements, height: needed > height ? { ...section.height, [device]: needed } : section.height };
}

export type Guides = { x: number[]; y: number[] };

/**
 * Snaps a box being dragged to the section's edges and center and to other elements' edges and
 * centers, within `threshold` pixels. Returns the snapped box and the lines it snapped to.
 */
export function snapBox(box: Box, others: Box[], width: number, threshold = 6): { box: Box; guides: Guides } {
  const xs = [0, width / 2, width, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])];
  const ys = others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h]);
  const best = (edges: number[], targets: number[]) => {
    let found: { offset: number; line: number } | null = null;
    for (const edge of edges) {
      for (const t of targets) {
        const offset = t - edge;
        if (Math.abs(offset) <= threshold && (!found || Math.abs(offset) < Math.abs(found.offset))) found = { offset, line: t };
      }
    }
    return found;
  };
  const sx = best([box.x, box.x + box.w / 2, box.x + box.w], xs);
  const sy = best([box.y, box.y + box.h / 2, box.y + box.h], ys);
  return {
    box: { ...box, x: box.x + (sx?.offset ?? 0), y: box.y + (sy?.offset ?? 0) },
    guides: { x: sx ? [sx.line] : [], y: sy ? [sy.line] : [] },
  };
}

/** The eight handles, by which edges they move. */
export const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type Handle = (typeof HANDLES)[number];

/**
 * A box resized by dragging `handle` by (dx, dy). `keepAspect` holds its proportions from a
 * corner. Boxes never get smaller than `min` pixels across.
 */
export function resizeBox(start: Box, handle: Handle, dx: number, dy: number, keepAspect = false, min = 12): Box {
  let { x, y, w, h } = start;
  if (handle.includes("e")) w = start.w + dx;
  if (handle.includes("w")) w = start.w - dx;
  if (handle.includes("s")) h = start.h + dy;
  if (handle.includes("n")) h = start.h - dy;
  w = Math.max(min, w);
  h = Math.max(min, h);
  if (keepAspect && handle.length === 2) {
    const ratio = start.w / Math.max(start.h, 1);
    if (Math.abs(w / start.w) > Math.abs(h / start.h)) h = w / ratio;
    else w = h * ratio;
  }
  if (handle.includes("w")) x = start.x + start.w - w;
  if (handle.includes("n")) y = start.y + start.h - h;
  const r = (n: number) => Math.round(n);
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}

/** Moves an element up or down the stack: later elements are drawn on top. */
export function restack<T extends { id: string }>(elements: T[], id: string, to: "forward" | "backward" | "front" | "back"): T[] {
  const from = elements.findIndex((e) => e.id === id);
  if (from < 0) return elements;
  const next = [...elements];
  const [moving] = next.splice(from, 1);
  const index = to === "front" ? next.length : to === "back" ? 0 : Math.max(0, Math.min(next.length, from + (to === "forward" ? 1 : -1)));
  next.splice(index, 0, moving!);
  return next;
}

/** A copy of an element, a little below and to the right on every layout it has. */
export function duplicate(element: CanvasElement): CanvasElement {
  const nudge = (b: Box | null) => (b ? { ...b, x: b.x + 20, y: b.y + 20 } : null);
  return {
    ...structuredClone(element),
    id: newId(),
    at: { desktop: nudge(element.at.desktop)!, tablet: nudge(element.at.tablet), mobile: nudge(element.at.mobile) },
  };
}
