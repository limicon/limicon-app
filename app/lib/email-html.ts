/**
 * Formatted email: a cleaned rich text document (see `cleanRichText`) as HTML that mail programs
 * draw. Mail programs drop style sheets, so every style is inline, and every address is absolute.
 */
import type { RichDoc, RichNode } from "./rich-text";

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** A site address such as /media/abc.png made absolute, so it works from a mail program. */
function absolute(href: string, origin: string): string {
  return href.startsWith("/") && !href.startsWith("//") ? `${origin.replace(/\/+$/, "")}${href}` : href;
}

const HEADING_SIZE = { 2: "22px", 3: "18px", 4: "16px" } as const;

function align(attrs: { textAlign?: string } | undefined): string {
  return attrs?.textAlign && attrs.textAlign !== "left" ? `text-align:${attrs.textAlign};` : "";
}

function render(node: RichNode, origin: string): string {
  const kids = () => ("content" in node && node.content ? node.content.map((child) => render(child, origin)).join("") : "");
  switch (node.type) {
    case "doc":
      return kids();
    case "paragraph":
      return `<p style="margin:0 0 12px;${align(node.attrs)}">${kids() || "<br>"}</p>`;
    case "heading":
      return `<h${node.attrs.level} style="margin:16px 0 8px;font-size:${HEADING_SIZE[node.attrs.level]};${align(node.attrs)}">${kids()}</h${node.attrs.level}>`;
    case "bulletList":
      return `<ul style="margin:0 0 12px;padding-left:24px">${kids()}</ul>`;
    case "orderedList":
      return `<ol${node.attrs?.start ? ` start="${node.attrs.start}"` : ""} style="margin:0 0 12px;padding-left:24px">${kids()}</ol>`;
    case "listItem":
      // A list item's paragraphs sit tight, as they do on screen.
      return `<li>${kids().replace(/<p style="margin:0 0 12px;/g, '<p style="margin:0;')}</li>`;
    case "blockquote":
      return `<blockquote style="margin:0 0 12px;padding-left:12px;border-left:4px solid #c9dadc;color:#3a5359;font-style:italic">${kids()}</blockquote>`;
    case "hardBreak":
      return "<br>";
    case "horizontalRule":
      return '<hr style="border:0;border-top:1px solid #c9dadc;margin:16px 0">';
    case "image":
      return `<img src="${escapeHtml(absolute(node.attrs.src, origin))}" alt="${escapeHtml(node.attrs.alt ?? "")}" style="max-width:100%;height:auto;border-radius:6px">`;
    case "text": {
      let out = escapeHtml(node.text);
      for (const mark of node.marks ?? []) {
        if (mark.type === "bold") out = `<strong>${out}</strong>`;
        else if (mark.type === "italic") out = `<em>${out}</em>`;
        else if (mark.type === "underline") out = `<u>${out}</u>`;
        else if (mark.type === "strike") out = `<s>${out}</s>`;
        else if (mark.type === "textStyle") {
          // Colors were checked as #rrggbb when the document was cleaned.
          const style = `${mark.attrs.color ? `color:${mark.attrs.color};` : ""}${mark.attrs.backgroundColor ? `background-color:${mark.attrs.backgroundColor};` : ""}`;
          out = `<span style="${style}">${out}</span>`;
        } else if (mark.type === "link") out = `<a href="${escapeHtml(absolute(mark.attrs.href, origin))}" style="color:#1a6a77">${out}</a>`;
      }
      return out;
    }
  }
}

/** Plain text as HTML: escaped, with its line breaks kept. */
export function plainToEmailHtml(text: string): string {
  return `<div style="white-space:pre-wrap">${escapeHtml(text)}</div>`;
}

/**
 * A whole email's HTML: the document, then `quoted` (an earlier message's HTML, under a reply) in
 * the usual indented block. `origin` is the site's address, for its images and links.
 */
export function emailHtml(doc: RichDoc, origin: string, quoted?: { intro: string; html: string }): string {
  const quote = quoted
    ? `<div style="margin-top:16px;color:#3a5359">${escapeHtml(quoted.intro)}</div><blockquote style="margin:8px 0 0;padding-left:12px;border-left:2px solid #c9dadc;color:#3a5359">${quoted.html}</blockquote>`
    : "";
  return `<!DOCTYPE html><html><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#15383f">${render(doc, origin)}${quote}</body></html>`;
}

/** Just the document's HTML, without the page around it, for quoting under a later reply. */
export function richTextToEmailHtml(doc: RichDoc, origin: string): string {
  return render(doc, origin);
}
