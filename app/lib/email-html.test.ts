import { describe, expect, test } from "vitest";

import { emailHtml, escapeHtml, plainToEmailHtml, richTextToEmailHtml } from "./email-html";
import { cleanRichText, type RichDoc } from "./rich-text";

const origin = "https://limicon.example";

describe("formatted email", () => {
  test("draws formatting with inline styles", () => {
    const doc = cleanRichText({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [{ type: "text", text: "Welcome" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bold", marks: [{ type: "bold" }, { type: "italic" }] },
            { type: "text", text: " red", marks: [{ type: "textStyle", attrs: { color: "#AA0000" } }] },
          ],
        },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }] }] },
        { type: "paragraph" },
      ],
    })!;
    expect(richTextToEmailHtml(doc, origin)).toBe(
      '<h2 style="margin:16px 0 8px;font-size:22px;text-align:center;">Welcome</h2>' +
        '<p style="margin:0 0 12px;"><em><strong>Bold</strong></em><span style="color:#aa0000;"> red</span></p>' +
        '<ul style="margin:0 0 12px;padding-left:24px"><li><p style="margin:0;">One</p></li></ul>' +
        '<p style="margin:0 0 12px;"><br></p>',
    );
  });

  test("escapes text and makes the site's own addresses absolute", () => {
    const doc: RichDoc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "<script>&", marks: [{ type: "link", attrs: { href: "/media/a.pdf" } }] }] },
        { type: "image", attrs: { src: "/media/b.png", alt: 'a "b"' } },
      ],
    };
    const html = richTextToEmailHtml(doc, `${origin}/`);
    expect(html).toContain('<a href="https://limicon.example/media/a.pdf" style="color:#1a6a77">&lt;script&gt;&amp;</a>');
    expect(html).toContain('<img src="https://limicon.example/media/b.png" alt="a &quot;b&quot;"');
  });

  test("puts the earlier message under a reply", () => {
    const doc: RichDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Yes" }] }] };
    const html = emailHtml(doc, origin, { intro: "On Dec 1, Ada <ada@example.org> wrote:", html: plainToEmailHtml("Can you\nhelp?") });
    expect(html).toMatch(/^<!DOCTYPE html>.*<p style="margin:0 0 12px;">Yes<\/p>/);
    expect(html).toContain("On Dec 1, Ada &lt;ada@example.org&gt; wrote:");
    expect(html).toContain('<div style="white-space:pre-wrap">Can you\nhelp?</div></blockquote></body></html>');
    expect(escapeHtml(`'"`)).toBe("&#39;&quot;");
  });
});
