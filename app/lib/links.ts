/** A piece of plain text; one with `href` is a web or email address someone typed or pasted. */
export type LinkPiece = { text: string; href?: string };

const ADDRESS = /https?:\/\/[^\s<>"]+|(?<![\w@./-])www\.[^\s<>"]+|(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi;

/** Without the punctuation that ends the sentence, or closes the brackets, around an address. */
function trimmed(address: string) {
  let end = address.length;
  for (; end > 0; end--) {
    const last = address[end - 1]!;
    if (/[.,;:!?'*…”’»]/.test(last)) continue;
    const opening = last === ")" ? "(" : last === "]" ? "[" : null;
    // A bracket opened inside the address belongs to it, as in Wikipedia's.
    if (opening && !address.slice(0, end - 1).includes(opening)) continue;
    break;
  }
  return address.slice(0, end);
}

/** Splits plain text into words and the web and email addresses in it, which pages show as links. */
export function splitLinks(text: string): LinkPiece[] {
  const pieces: LinkPiece[] = [];
  let last = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const address = trimmed(match[0]);
    const web = /^https?:\/\/[^/]/i.test(address) || /^www\.[^.]+\../i.test(address);
    if (!web && !address.includes("@")) continue;
    const href = !web ? `mailto:${address}` : /^www\./i.test(address) ? `https://${address}` : address;
    if (match.index > last) pieces.push({ text: text.slice(last, match.index) });
    pieces.push({ text: address, href });
    last = match.index + address.length;
  }
  if (last < text.length) pieces.push({ text: text.slice(last) });
  return pieces;
}
