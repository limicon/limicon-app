import { describe, expect, it, test } from "vitest";

import { cleanBackground, cleanStoredSections, CORNER, newSection, pageLook, paperRuns, plainBlocks, readPageForm, slugFromTitle } from "./site-pages";

const key = "3f2a9c1e-1111-4222-8333-444455556666.png";
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const plain = { kind: "plain" };

/** A form as the page editor posts it: the whole page as JSON in `page`. */
function form(meta: Record<string, unknown>, sections: unknown[]) {
  const fields: Record<string, string> = { page: JSON.stringify({ meta, sections }) };
  return { get: (name: string) => fields[name] ?? null };
}

describe("readPageForm", () => {
  test("rebuilds each section from what was posted, in order", () => {
    const result = readPageForm(
      form({ title: " Our history ", slug: "our-history", menuLabel: "History", inMenu: true }, [
        { id: "a", type: "imageText", background: "tint", imageKey: key, alt: "The first gathering", imageSide: "right", doc: doc("It began in 2020.") },
        { id: "b", type: "buttons", buttons: [{ label: "Register", href: "/tickets", style: "primary" }, { label: "", href: "" }], align: "center" },
        { id: "c", type: "columns", columns: [doc("One"), doc("Two"), doc("Three"), doc("Four")], effect: "rise" },
      ]),
      false,
    );
    expect(result).toEqual({
      ok: true,
      meta: { title: "Our history", slug: "our-history", menuLabel: "History", inMenu: true, published: false },
      sections: [
        { id: "a", background: { kind: "tint" }, effect: "none", type: "imageText", imageKey: key, alt: "The first gathering", imageSide: "right", doc: doc("It began in 2020.") },
        { id: "b", background: plain, effect: "none", type: "buttons", buttons: [{ label: "Register", href: "/tickets", style: "primary" }], align: "center" },
        { id: "c", background: plain, effect: "rise", type: "columns", columns: [doc("One"), doc("Two"), doc("Three")] },
      ],
    });
  });

  test("the front page keeps its address and stays published", () => {
    const result = readPageForm(form({ title: "Home", slug: "elsewhere" }, []), true);
    expect(result).toMatchObject({ ok: true, meta: { slug: "home", published: true, inMenu: false } });
  });

  test("refuses a missing title, a bad or taken address, and a button without a safe link", () => {
    const result = readPageForm(form({ title: "", slug: "faq" }, [{ id: "b", type: "buttons", buttons: [{ label: "Click", href: "javascript:alert(1)" }] }]), false);
    expect(result).toMatchObject({ ok: false, errors: { title: expect.any(String), slug: expect.any(String), section: { b: expect.any(String) } } });
    expect(readPageForm(form({ title: "X", slug: "Has Spaces" }, []), false)).toMatchObject({ ok: false, errors: { slug: expect.any(String) } });
    const canvas = { ...newSection("canvas", "c"), elements: [{ id: "k", kind: "button", label: "Go", href: "javascript:x", at: { desktop: { x: 0, y: 0, w: 100, h: 40 } } }] };
    expect(readPageForm(form({ title: "X", slug: "x" }, [canvas]), false)).toMatchObject({ ok: false, errors: { section: { c: expect.any(String) } } });
  });

  test("refuses a page that can't be read", () => {
    expect(readPageForm({ get: () => "{not json" }, false)).toMatchObject({ ok: false, errors: { sections: expect.any(String) } });
  });

  test("drops unknown kinds of section and images that aren't uploads", () => {
    const result = readPageForm(form({ title: "T", slug: "t" }, [{ id: "x", type: "iframe" }, { id: "i", type: "image", imageKey: "../../secret.png" }]), false);
    expect(result).toMatchObject({ ok: true, sections: [{ id: "i", type: "image", imageKey: null }] });
  });
});

describe("cleanStoredSections", () => {
  test("keeps good sections and skips broken ones", () => {
    expect(
      cleanStoredSections([
        { id: "event", type: "event" },
        { id: "t", type: "text", doc: doc("Hi"), background: "dark" },
        { id: "BAD ID", type: "text" },
        { id: "u", type: "unknown" },
        "nonsense",
      ]),
    ).toEqual([
      { id: "event", type: "event", background: plain, effect: "none" },
      { id: "t", type: "text", doc: doc("Hi"), background: { kind: "dark" }, effect: "none" },
    ]);
    expect(cleanStoredSections(null)).toEqual([]);
  });

  test("cleans a free layout's elements, keeping only safe links, colors and uploads", () => {
    const [section] = cleanStoredSections([
      {
        id: "c",
        type: "canvas",
        height: { desktop: 99_999, tablet: null },
        custom: { tablet: true },
        elements: [
          {
            id: "t",
            kind: "text",
            doc: doc("Hello"),
            at: { desktop: { x: 10, y: 20, w: 300, h: 50 }, tablet: { x: 5, y: 5, w: 200, h: 40 } },
            color: "red; background: url(x)",
            fill: "#ABCDEF",
            link: "javascript:alert(1)",
            font: "comic-sans",
            size: 1000,
          },
          { id: "i", kind: "image", imageKey: key, at: { desktop: { x: 0, y: 0, w: 100, h: 100 } }, border: "theme:cream", effect: "explode" },
          { id: "n", kind: "image", at: {} },
          { id: "s", kind: "sparkle", at: { desktop: { x: 0, y: 0, w: 1, h: 1 } } },
        ],
      },
    ]);
    expect(section).toMatchObject({
      type: "canvas",
      height: { desktop: 4000, tablet: null, mobile: null },
      custom: { tablet: true, mobile: false },
      elements: [
        {
          id: "t",
          kind: "text",
          at: { desktop: { x: 10, y: 20, w: 300, h: 50 }, tablet: { x: 5, y: 5, w: 200, h: 40 }, mobile: null },
          color: "theme:deep",
          fill: "#abcdef",
          link: "",
          font: "body",
          size: 200,
        },
        { id: "i", kind: "image", imageKey: key, border: "theme:cream", effect: "none" },
      ],
    });
    expect(section?.type === "canvas" && section.elements).toHaveLength(2);
  });

  test("rounds every box: square or tiny corners become the standard, and buttons keep no corners of their own", () => {
    const at = { desktop: { x: 0, y: 0, w: 100, h: 40 } };
    const [section] = cleanStoredSections([
      {
        id: "c",
        type: "canvas",
        elements: [
          { id: "t", kind: "text", doc: doc("Hi"), at, radius: 0 },
          { id: "i", kind: "image", imageKey: key, at, radius: 2 },
          { id: "s", kind: "shape", at, radius: 20 },
          { id: "b", kind: "button", label: "Go", href: "/tickets", at, radius: 0 },
        ],
      },
    ]);
    const elements = section?.type === "canvas" ? section.elements : [];
    expect(elements.map((e) => ("radius" in e ? e.radius : "none"))).toEqual([CORNER, CORNER, 20, "none"]);
  });
});

test("cleanBackground reads the starting styles by name and designed backgrounds in full", () => {
  expect(cleanBackground("tint")).toEqual({ kind: "tint" });
  expect(cleanBackground("sparkly")).toEqual({ kind: "plain" });
  expect(cleanBackground({ kind: "gradient", from: "#000000", to: "theme:main", angle: 900, ink: "light" })).toEqual({
    kind: "gradient", from: "#000000", to: "theme:main", angle: 360, ink: "light",
  });
  expect(cleanBackground({ kind: "image", imageKey: "../x.png", overlayOpacity: 50, fixed: true })).toEqual({
    kind: "image", imageKey: null, overlay: "theme:night", overlayOpacity: 50, fixed: true, ink: "dark",
  });
});

test("slugFromTitle makes an address from a title", () => {
  expect(slugFromTitle("Our History & Roots!")).toBe("our-history-roots");
  expect(slugFromTitle("???")).toBe("page");
});

describe("the dock and steps sections", () => {
  it("keep three bottles, with their words' line breaks", () => {
    const [dock] = cleanStoredSections([
      { id: "d1", type: "dock", sign: "  One\r\n\r\nTwo  ", bottles: [{ title: " Hi ", message: "a\n\n- b" }, { title: 5 }] },
    ]);
    expect(dock).toMatchObject({
      type: "dock",
      sign: "One\n\nTwo",
      bottles: [{ title: "Hi", message: "a\n\n- b" }, { title: "", message: "" }, { title: "", message: "" }],
    });
  });

  it("keep steps' titles and words, and a known layout", () => {
    const [steps] = cleanStoredSections([
      { id: "s1", type: "steps", heading: "How", layout: "sideways", steps: [{ title: "One", text: "Words" }, "junk"] },
    ]);
    expect(steps).toMatchObject({ type: "steps", heading: "How", layout: "columns", steps: [{ title: "One", text: "Words" }, { title: "", text: "" }] });
  });

  it("read the night background back", () => {
    const [section] = cleanStoredSections([{ id: "t1", type: "text", doc: null, background: { kind: "night" } }]);
    expect(section?.background).toEqual({ kind: "night" });
  });
});

describe("paperRuns", () => {
  const night = { kind: "night" } as const;
  const ids = (input: unknown[]) => paperRuns(cleanStoredSections(input)).map((run) => run.map((s) => s.id));

  it("puts a section that joins above on the paper before it", () => {
    expect(
      ids([
        { id: "a", type: "steps", background: night, heading: "", steps: [] },
        { id: "b", type: "text", background: night, doc: null, joinAbove: true },
        { id: "c", type: "text", background: night, doc: null },
      ]),
    ).toEqual([["a", "b"], ["c"]]);
  });

  it("keeps a section on its own paper when either side isn't on paper", () => {
    expect(
      ids([
        { id: "a", type: "buttons", background: night, buttons: [], joinAbove: true },
        { id: "b", type: "text", background: night, doc: null, joinAbove: true },
        { id: "c", type: "text", background: "plain", doc: null, joinAbove: true },
      ]),
    ).toEqual([["a"], ["b"], ["c"]]);
  });

  it("keeps joinAbove only when it's true", () => {
    const [a, b] = cleanStoredSections([
      { id: "a", type: "text", doc: null, joinAbove: "yes" },
      { id: "b", type: "text", doc: null, joinAbove: true },
    ]);
    expect(a).not.toHaveProperty("joinAbove");
    expect(b?.joinAbove).toBe(true);
  });
});

describe("pageLook", () => {
  it("is dock for a page opening on the dock, night for one opening on the night background", () => {
    expect(pageLook(cleanStoredSections([{ id: "d1", type: "dock" }, { id: "t1", type: "text" }]))).toBe("dock");
    expect(pageLook(cleanStoredSections([{ id: "t1", type: "text", background: { kind: "night" } }]))).toBe("night");
    expect(pageLook(cleanStoredSections([{ id: "t1", type: "text" }]))).toBeNull();
    expect(pageLook([])).toBeNull();
  });
});

describe("plainBlocks", () => {
  it("splits paragraphs on blank lines and gathers bullets", () => {
    expect(plainBlocks("First line\nsame paragraph\n\n- one\n- two\n\nLast")).toEqual([
      { kind: "p", text: "First line\nsame paragraph" },
      { kind: "ul", items: ["one", "two"] },
      { kind: "p", text: "Last" },
    ]);
  });

  it("lets a bullet list follow a line in the same paragraph", () => {
    expect(plainBlocks("Principles:\n- Whoever comes\n• Whatever happens")).toEqual([
      { kind: "p", text: "Principles:" },
      { kind: "ul", items: ["Whoever comes", "Whatever happens"] },
    ]);
  });

  it("is empty for empty text", () => {
    expect(plainBlocks("  \n\n ")).toEqual([]);
  });
});
