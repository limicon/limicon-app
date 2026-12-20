import { describe, expect, test } from "vitest";

import { readSocialText } from "./social-text";

const read = (content: unknown[], kind: "post" | "message" = "message", max = 100) =>
  readSocialText(JSON.stringify({ type: "doc", content }), { kind, max, empty: "Write something." });
const text = (value: string, ...marks: object[]) => ({ type: "text", text: value, ...(marks.length ? { marks } : {}) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });

describe("social text", () => {
  test("text without formatting keeps no document", () => {
    expect(read([p(text("Hello 🌱")), p(text("there"))])).toEqual({ ok: true, body: "Hello 🌱\nthere", doc: null });
  });

  test("messages keep bold, italic and underline, and drop links and headings but not their words", () => {
    const result = read([
      { type: "heading", attrs: { level: 2 }, content: [text("Big")] },
      p(text("bold", { type: "bold" }), text("link", { type: "link", attrs: { href: "https://example.org" } }), text("struck", { type: "strike" })),
      { type: "bulletList", content: [{ type: "listItem", content: [p(text("item"))] }] },
      { type: "image", attrs: { src: "https://example.org/a.png" } },
    ]);
    expect(result).toEqual({
      ok: true,
      body: "Big\nboldlinkstruck\nitem",
      doc: { type: "doc", content: [p(text("Big")), p(text("bold", { type: "bold" }), text("link"), text("struck")), p(text("item"))] },
    });
  });

  test("posts keep headings, lists and safe links, but not images or unsafe links", () => {
    const list = { type: "bulletList", content: [{ type: "listItem", content: [p(text("item"))] }] };
    const link = text("here", { type: "link", attrs: { href: "https://example.org" } });
    const result = read(
      [list, p(link, text("bad", { type: "link", attrs: { href: "javascript:alert(1)" } })), { type: "image", attrs: { src: "https://example.org/a.png" } }],
      "post",
    );
    expect(result).toEqual({ ok: true, body: "• item\nherebad", doc: { type: "doc", content: [list, p(link, text("bad"))] } });
  });

  test("empty, invalid and too-long text is refused", () => {
    expect(read([p(text("   "))])).toEqual({ ok: false, problem: "Write something." });
    expect(read([{ type: "image", attrs: { src: "https://example.org/a.png" } }])).toEqual({ ok: false, problem: "Write something." });
    expect(readSocialText("not json", { kind: "post", max: 5, empty: "Write something." }).ok).toBe(false);
    expect(read([p(text("x".repeat(101)))])).toEqual({ ok: false, problem: "Keep it to 100 characters." });
    expect(read([p(text("x".repeat(100)))]).ok).toBe(true);
  });

  test("a message with a picture needs no words, but its words still have a limit", () => {
    const options = { kind: "message" as const, max: 5, empty: "Write something.", allowEmpty: true };
    expect(readSocialText("", options)).toEqual({ ok: true, body: "", doc: null });
    expect(readSocialText(JSON.stringify({ type: "doc", content: [p()] }), options)).toEqual({ ok: true, body: "", doc: null });
    expect(readSocialText(JSON.stringify({ type: "doc", content: [p(text("too long"))] }), options).ok).toBe(false);
  });
});
