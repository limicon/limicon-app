import { describe, expect, test } from "vitest";

import {
  addElement,
  boxFor,
  customize,
  duplicate,
  flowOrder,
  fontSizeFor,
  heightFor,
  isFlow,
  placeElement,
  resizeBox,
  restack,
  snapBox,
  uncustomize,
} from "./canvas";
import { newElement, newSection, type Box, type CanvasSection } from "./site-pages";

function canvas(...boxes: Box[]): CanvasSection {
  const section = newSection("canvas", "c") as CanvasSection;
  return { ...section, height: { desktop: 500, tablet: null, mobile: null }, elements: boxes.map((b, i) => newElement("shape", `e${i}`, b)) };
}

describe("layouts per device", () => {
  test("tablets scale the desktop layout until they have their own", () => {
    const s = canvas({ x: 100, y: 200, w: 500, h: 100 });
    expect(boxFor(s.elements[0]!, s, "tablet")).toEqual({ x: 76.8, y: 153.6, w: 384, h: 76.8 });
    expect(heightFor(s, "tablet")).toBe(384);
    const own = customize(s, "tablet");
    expect(own.custom.tablet).toBe(true);
    expect(own.elements[0]!.at.tablet).toEqual({ x: 76.8, y: 153.6, w: 384, h: 76.8 });
    const moved = placeElement(own, "tablet", "e0", { x: 0, y: 0, w: 100, h: 50 });
    expect(boxFor(moved.elements[0]!, moved, "tablet")).toEqual({ x: 0, y: 0, w: 100, h: 50 });
    expect(boxFor(moved.elements[0]!, moved, "desktop")).toEqual({ x: 100, y: 200, w: 500, h: 100 });
    expect(uncustomize(moved, "tablet").elements[0]!.at.tablet).toBeNull();
  });

  test("phones stack the elements until they have a layout of their own", () => {
    const s = canvas({ x: 500, y: 10, w: 400, h: 200 }, { x: 0, y: 14, w: 400, h: 100 }, { x: 0, y: 300, w: 1000, h: 50 });
    expect(isFlow(s, "mobile")).toBe(true);
    expect(boxFor(s.elements[0]!, s, "mobile")).toBeNull();
    // Tops within a few pixels are one row, read left to right.
    expect(flowOrder(s.elements).map((e) => e.id)).toEqual(["e1", "e0", "e2"]);
    const own = customize(s, "mobile");
    expect(isFlow(own, "mobile")).toBe(false);
    expect(own.elements.find((e) => e.id === "e1")!.at.mobile).toEqual({ x: 16, y: 24, w: 343, h: 86 });
    const measured = customize(s, "mobile", { boxes: { e0: { x: 1, y: 2, w: 3, h: 4 } }, height: 900 });
    expect(measured.height.mobile).toBe(900);
    expect(measured.elements[0]!.at.mobile).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });

  test("text shrinks on smaller screens unless a phone size is set", () => {
    expect(fontSizeFor({ size: 60, sizeMobile: null }, "mobile")).toBe(42);
    expect(fontSizeFor({ size: 16, sizeMobile: null }, "mobile")).toBe(16);
    expect(fontSizeFor({ size: 60, sizeMobile: 30 }, "mobile")).toBe(30);
    expect(fontSizeFor({ size: 50, sizeMobile: null }, "tablet")).toBe(38.4);
    expect(fontSizeFor({ size: 16, sizeMobile: null }, "tablet")).toBe(14);
    expect(fontSizeFor({ size: 12, sizeMobile: null }, "tablet")).toBe(12);
  });

  test("something added after phones got their own layout goes below everything there", () => {
    const own = customize(customize(canvas({ x: 0, y: 0, w: 1000, h: 100 }), "mobile"), "tablet");
    const added = addElement(own, newElement("image", "new", { x: 600, y: 0, w: 400, h: 200 }));
    const box = added.elements.find((e) => e.id === "new")!.at;
    expect(box.mobile).toEqual({ x: 16, y: 74, w: 343, h: 172 });
    expect(added.height.mobile).toBe(270);
    expect(box.tablet).toEqual({ x: 460.8, y: 0, w: 307.2, h: 153.6 });
    // Without layouts of their own, nothing extra is stored.
    expect(addElement(canvas(), newElement("text", "t", { x: 0, y: 0, w: 10, h: 10 })).elements[0]!.at).toEqual({ desktop: { x: 0, y: 0, w: 10, h: 10 }, tablet: null, mobile: null });
  });

  test("placing an element lower makes the section taller", () => {
    const s = placeElement(canvas({ x: 0, y: 0, w: 10, h: 10 }), "desktop", "e0", { x: 0, y: 600, w: 10, h: 100 });
    expect(s.height.desktop).toBe(708);
  });
});

test("snapBox snaps to the center and to other elements' edges, and says where", () => {
  const others = [{ x: 100, y: 100, w: 200, h: 100 }];
  expect(snapBox({ x: 403, y: 400, w: 200, h: 50 }, others, 1000)).toEqual({ box: { x: 400, y: 400, w: 200, h: 50 }, guides: { x: [500], y: [] } });
  expect(snapBox({ x: 304, y: 197, w: 50, h: 50 }, others, 1000)).toEqual({ box: { x: 300, y: 200, w: 50, h: 50 }, guides: { x: [300], y: [200] } });
  expect(snapBox({ x: 620, y: 620, w: 50, h: 50 }, others, 1000).guides).toEqual({ x: [], y: [] });
});

test("resizeBox moves the edges a handle holds, and can keep proportions", () => {
  const start = { x: 100, y: 100, w: 200, h: 100 };
  expect(resizeBox(start, "se", 50, 20)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
  expect(resizeBox(start, "nw", 50, 20)).toEqual({ x: 150, y: 120, w: 150, h: 80 });
  expect(resizeBox(start, "e", -500, 0)).toEqual({ x: 100, y: 100, w: 12, h: 100 });
  expect(resizeBox(start, "se", 100, 0, true)).toEqual({ x: 100, y: 100, w: 300, h: 150 });
  expect(resizeBox(start, "sw", 0, 0, true)).toEqual(start);
});

test("restack moves an element up and down the stack", () => {
  const els = ["a", "b", "c", "d"].map((id) => ({ id }));
  const ids = (list: { id: string }[]) => list.map((e) => e.id).join("");
  expect(ids(restack(els, "a", "front"))).toBe("bcda");
  expect(ids(restack(els, "d", "back"))).toBe("dabc");
  expect(ids(restack(els, "b", "forward"))).toBe("acbd");
  expect(ids(restack(els, "a", "backward"))).toBe("abcd");
});

test("duplicate copies an element just below and to the right, with a new id", () => {
  const original = newElement("text", "orig", { x: 10, y: 10, w: 100, h: 20 });
  const copy = duplicate(original);
  expect(copy.id).not.toBe("orig");
  expect(copy.at.desktop).toEqual({ x: 30, y: 30, w: 100, h: 20 });
  expect(copy.kind).toBe("text");
});
