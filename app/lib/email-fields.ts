/**
 * Fields admins type into an email's wording, such as `{first name}`, which are filled in for each
 * person it goes to. Names are matched without regard to case or extra spaces; a field the email
 * doesn't know stays as typed, so a stray brace in the text is left alone.
 */
import type { RichDoc, RichNode } from "./rich-text";

/** A field's name as written between braces, such as "first name", tidied for matching. */
function key(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLowerCase();
}

const FIELD = /\{([^{}\n]{1,40})\}/g;

/** `text` with each known `{field}` replaced by its value. */
export function fillText(text: string, values: Record<string, string>): string {
  const known = new Map(Object.entries(values).map(([name, value]) => [key(name), value]));
  return text.replace(FIELD, (whole, name: string) => known.get(key(name)) ?? whole);
}

/** A copy of `doc` with each known `{field}` in its text filled in, and in its links' addresses. */
export function fillDoc(doc: RichDoc, values: Record<string, string>): RichDoc {
  const fill = (node: RichNode): RichNode => {
    if (node.type === "text") {
      const marks = node.marks?.map((mark) =>
        mark.type === "link" ? { ...mark, attrs: { ...mark.attrs, href: fillText(mark.attrs.href, values) } } : mark,
      );
      return { ...node, text: fillText(node.text, values), ...(marks ? { marks } : {}) };
    }
    if ("content" in node && node.content) return { ...node, content: node.content.map(fill) } as RichNode;
    return node;
  };
  return fill(doc) as RichDoc;
}

/** The fields `text` uses that aren't in `allowed`, as typed, once each: likely typos. */
export function unknownFields(text: string, allowed: string[]): string[] {
  const ok = new Set(allowed.map(key));
  const found = new Map<string, string>();
  for (const [, name] of text.matchAll(FIELD)) if (!ok.has(key(name!)) && !found.has(key(name!))) found.set(key(name!), `{${name}}`);
  return [...found.values()];
}
