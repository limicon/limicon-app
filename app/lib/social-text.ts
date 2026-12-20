/**
 * The formatted text members write in Community and chats. It's posted as a TipTap document and
 * cleaned here. Its plain text is what's searched, quoted and archived, and the document is kept
 * beside it only when there's formatting to keep.
 */
import { readRichText, richTextToPlain, type RichDoc, type RichMark, type RichNode } from "~/lib/rich-text";

/** Posts take headings, lists, quotes, alignment and links; messages (comments and chats) only bold, italic and underline. */
export type SocialKind = "post" | "message";

const POST_NODES = new Set<RichNode["type"]>(["heading", "bulletList", "orderedList", "listItem", "blockquote"]);
const MESSAGE_MARKS = new Set<RichMark["type"]>(["bold", "italic", "underline"]);

/** Keeps what `kind` allows. A block it doesn't allow gives way to what's inside it. */
function restrict(nodes: RichNode[], kind: SocialKind): RichNode[] {
  return nodes.flatMap((node): RichNode[] => {
    switch (node.type) {
      case "text": {
        const marks = kind === "post" ? node.marks : node.marks?.filter((m) => MESSAGE_MARKS.has(m.type));
        return [{ type: "text", text: node.text, ...(marks?.length ? { marks } : {}) }];
      }
      case "hardBreak":
        return [node];
      case "paragraph":
        return [{ type: "paragraph", ...(kind === "post" && node.attrs ? { attrs: node.attrs } : {}), content: restrict(node.content ?? [], kind) }];
      case "horizontalRule":
      case "image":
        return [];
      default: {
        const content = restrict(node.content ?? [], kind);
        if (kind === "post" && POST_NODES.has(node.type)) return [{ ...node, content } as RichNode];
        return node.type === "heading" ? [{ type: "paragraph", content }] : content;
      }
    }
  });
}

const isPlain = (doc: RichDoc) =>
  doc.content.every(
    (block) =>
      block.type === "paragraph" && !block.attrs && (block.content ?? []).every((n) => n.type === "hardBreak" || (n.type === "text" && !n.marks?.length)),
  );

export type SocialText = { ok: true; body: string; doc: RichDoc | null } | { ok: false; problem: string };

/**
 * The text posted from a social editor's hidden field, or why it can't be saved. With
 * `allowEmpty`, for a message with a picture, no words are fine.
 */
export function readSocialText(value: unknown, options: { kind: SocialKind; max: number; empty: string; allowEmpty?: boolean }): SocialText {
  const empty: SocialText = options.allowEmpty ? { ok: true, body: "", doc: null } : { ok: false, problem: options.empty };
  const tooLong = { ok: false as const, problem: `Keep it to ${options.max.toLocaleString("en-US")} characters.` };
  // Formatting takes room too, but not this much for text within the limit.
  if (typeof value === "string" && value.length > 20_000 + options.max * 40) return tooLong;
  const read = readRichText(value);
  if (!read) return empty;
  const doc: RichDoc = { type: "doc", content: restrict(read.content, options.kind) };
  const body = richTextToPlain(doc);
  if (!body) return empty;
  if ([...body].length > options.max) return tooLong;
  return { ok: true, body, doc: isPlain(doc) ? null : doc };
}
